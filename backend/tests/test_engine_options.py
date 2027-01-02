"""Settings that an added engine declares for itself, from engine.toml to its command."""

import asyncio
import json
import shutil
from pathlib import Path

import pytest
import trimesh
from test_custom_engines import BASE, add, toolbox  # noqa: F401 - a fixture

from app.domain.device import Device
from app.domain.engine import JobOptions
from app.domain.errors import BadOptionsError, PipelineError
from app.pipeline.builder import Builder
from app.pipeline.custom import CustomTrainer, as_choice, read_engine

EXAMPLES = Path(__file__).resolve().parents[2] / "engines" / "examples"
OPTIONS = '''
[[options]]
name = "sh_degree"
label = "Colour detail"
type = "integer"
min = 0
max = 3
default = 2

[[options]]
name = "rate"
label = "Learning rate"
description = "How fast it learns."
type = "number"
min = -1
max = 1
default = 0.00001

[[options]]
name = "strategy"
label = "Strategy"
type = "choice"
choices = ["default", "configs/mcmc", "a; rm -rf $HOME && echo `x`"]
default = "default"

[[options]]
name = "masks"
label = "Use masks"
type = "switch"
flag = "--use_masks"
'''
COMMAND = '"{python}", "train.py", "{dataset}", "{output}", "{steps}"'
WITH = COMMAND + ', "--sh={sh_degree}", "--rate", "{rate}", "{strategy}", "{masks}"'
ENGINE = BASE.replace(COMMAND, WITH) + OPTIONS
VALUES = {"dataset": "d", "output": "o", "steps": 7000}


@pytest.fixture
def engine(tmp_path):
    return read_engine(add(tmp_path, text=ENGINE) / "engine.toml")


def test_the_command_gets_the_values(engine):
    def last(chosen):
        return engine.arguments(VALUES, chosen)[5:]

    assert last(None) == last({}) == ["--sh=2", "--rate", "0.00001", "default"]
    # A value is one argument whatever is in it, and a number never looks like an option.
    shell = "a; rm -rf $HOME && echo `x`"
    assert last({"masks": True, "rate": -0.00002, "strategy": shell, "sh_degree": 0}) == [
        "--sh=0", "--rate", "-0.00002", shell, "--use_masks"
    ]
    # Words inside a value are not filled in.
    assert "{output}" not in "".join(last({}))


@pytest.mark.parametrize(
    ("given", "message"),
    [
        ({"sh_degree": 4}, "Colour detail must be a whole number from 0 to 3."),
        ({"sh_degree": -1}, "Colour detail must be"),
        ({"sh_degree": 1.5}, "Colour detail must be"),
        ({"sh_degree": True}, "Colour detail must be"),
        ({"sh_degree": "2"}, "Colour detail must be"),
        ({"sh_degree": "2 --config /etc/passwd"}, "Colour detail must be"),
        ({"sh_degree": None}, "Colour detail must be"),
        ({"sh_degree": [1]}, "Colour detail must be"),
        ({"rate": float("nan")}, "Learning rate must be a number from -1 to 1."),
        ({"rate": float("inf")}, "Learning rate must be"),
        ({"rate": 10**400}, "Learning rate must be"),
        ({"strategy": "--help"}, "Strategy must be one of: default, configs/mcmc"),
        ({"strategy": "../../secret"}, "Strategy must be one of"),
        ({"strategy": ["default"]}, "Strategy must be one of"),
        ({"masks": "--other"}, "Use masks must be on or off."),
        ({"masks": 1}, "Use masks must be on or off."),
        ({"output": "/etc"}, "There is no setting output. Ready: masks, rate, sh_degree, strategy."),
    ],
)
def test_other_values_are_refused(engine, given, message):
    with pytest.raises(PipelineError) as error:
        engine.arguments(VALUES, given)
    assert message in str(error.value)


@pytest.mark.parametrize(
    ("old", "new", "message"),
    [
        ("[[options]]\nname = \"sh_degree\"", "[options]\nname = \"sh_degree\"", ""),
        ('name = "sh_degree"', 'name = "Sh-degree"', "option Sh-degree: name may hold"),
        ('name = "sh_degree"', 'name = "output"', "{output} is already a word"),
        ('name = "sh_degree"', 'name = "last_step"', "{last_step} is already a word"),
        ('name = "sh_degree"', "", "option 1: name may hold"),
        ('name = "rate"', 'name = "sh_degree"', "the name is there twice"),
        ('label = "Strategy"', "", "option strategy: label is missing"),
        ('type = "choice"', 'type = "path"', "type must be one of: integer, number, choice, switch"),
        ("min = 0", "", "option sh_degree: min must be a whole number"),
        ("min = 0", "min = 0.5", "min must be a whole number"),
        ("min = 0", "min = true", "min must be a whole number"),
        ("min = 0", "min = 3", "min must be smaller than max"),
        ("max = 1\n", "max = inf\n", "max is too large"),
        ("max = 1\n", "maxi = 1\n", "unknown entries: maxi. Did you mean max?"),
        ("default = 2", "default = 4", "default is not allowed. Colour detail must be"),
        ("default = 2", "", "default is missing"),
        ('default = "default"', 'default = "other"', "default is not allowed"),
        ('"configs/mcmc"', '"--help"', "may not start with -"),
        ('"configs/mcmc"', '"/etc/passwd"', "lead out of the folder"),
        ('"configs/mcmc"', '"a/../../b"', "lead out of the folder"),
        ('"configs/mcmc"', '"..\\\\b"', "lead out of the folder"),
        ('"configs/mcmc"', '"C:\\\\b"', "lead out of the folder"),
        ('"configs/mcmc"', '"~/b"', "lead out of the folder"),
        ('"configs/mcmc"', '"default"', "2 to 20 different"),
        ('"configs/mcmc"', '"a\\nb"', "on one line"),
        ('flag = "--use_masks"', "", "flag must be one word"),
        ('flag = "--use_masks"', 'flag = "--a b"', "flag must be one word"),
        ('flag = "--use_masks"', 'flag = "{output}"', "flag must be one word"),
        ('"{masks}"', '"--masks={masks}"', "write {masks} as an entry of its own"),
        (', "{masks}"', "", "option masks: command must use {masks}"),
        ('"{python}", "train.py"', '"{strategy}", "train.py"', "Write {strategy} as entries"),
        ('result = "out', 'result = "{strategy}', "result may not use {strategy}"),
    ],
)
def test_mistakes_in_the_file_are_explained(tmp_path, old, new, message):
    assert old in ENGINE
    with pytest.raises(ValueError) as error:
        read_engine(add(tmp_path, text=ENGINE.replace(old, new, 1)) / "engine.toml")
    assert message in str(error.value)


def test_there_are_not_too_many(tmp_path):
    one = '[[options]]\nname = "o{0}"\nlabel = "O"\ntype = "switch"\nflag = "-o"\n'
    text = BASE.replace("{output}", "{output}" + '", "'.join(["", *(f"{{o{n}}}" for n in range(9))]))
    with pytest.raises(ValueError, match="8 options at most"):
        read_engine(add(tmp_path, text=text + "".join(one.replace("{0}", str(n)) for n in range(9))) / "engine.toml")


def test_a_build_keeps_its_values(ready, local, container, offer, photo, engine):
    """Over the upload form, the list, and building again."""
    choice = as_choice(engine, (Device("cpu", "", None, 4),))
    offer(trainers=[type(choice)("brush"), type(choice)("mine", None, choice.info, ("cpu",), choice.options)])
    files = [("files", (f"{n}.jpg", photo(size=(32 + n, 24)), "image/jpeg")) for n in range(3)]

    shown = local.get("/health").json()["engines"]["trainers"][-1]["options"]
    assert shown[0] == {
        "name": "sh_degree", "label": "Colour detail", "type": "integer", "default": 2, "min": 0, "max": 3
    }
    assert shown[2]["choices"][:2] == ["default", "configs/mcmc"]
    assert shown[3] == {"name": "masks", "label": "Use masks", "type": "switch", "default": False}

    def upload(raw, trainer="mine"):
        return local.post("/api/upload", files=files, data={"trainer": trainer, "engine_options": raw})

    for raw in ("[1]", "{", '"a"', "[" * 100_000, '{"a": ' + "9" * 5000 + "}"):
        assert upload(raw).json()["detail"] == "engine_options must be a JSON object."
    assert upload('{"rate": NaN}').status_code == 400
    assert "There is no setting a" in upload('{"a": 1}', "brush").json()["detail"]

    first = upload('{"sh_degree": 3, "masks": true}').json()["job_id"]
    usual = {"sh_degree": 2, "rate": 0.00001, "strategy": "default", "masks": False}
    chosen = {**usual, "sh_degree": 3, "masks": True}
    assert ready[-1][1].engine_options == chosen
    assert local.get(f"/api/result/{first}").json()["options"]["engine_options"] == chosen

    def again(**body):
        reply = local.post(f"/api/jobs/{first}/rebuild", json=body)
        return ready[-1][1].engine_options if reply.status_code == 200 else reply.json()["detail"]

    assert again() == chosen
    assert again(engine_options={"rate": 0.5}) == {**chosen, "rate": 0.5}
    assert "Colour detail must be" in again(engine_options={"sh_degree": 9})
    assert again(engine="brush") == {}
    assert again(engine="brush", engine_options={"rate": 0.5}).startswith("Brush: There is no setting rate")


def test_values_are_the_same_after_a_restart():
    values = {"a": True, "b": 1, "c": 1.0, "d": "x"}
    again = JobOptions.model_validate_json(JobOptions(engine_options=values).model_dump_json())
    assert [(type(v), v) for v in again.engine_options.values()] == [(type(v), v) for v in values.values()]


def test_what_an_engine_no_longer_has_is_forgotten(container, offer, ready, engine, monkeypatch):
    choice = as_choice(engine, ())
    offer(trainers=[type(choice)("mine", None, choice.info, (), choice.options)])
    job = container.repository.create_job("a", filenames=["a"], options=JobOptions(
        engine="mine", engine_options={"sh_degree": 7, "rate": 0.5, "gone": 1}
    ))
    uploads = container.repository.get_job_dir(job.id) / "uploads"
    uploads.mkdir(parents=True, exist_ok=True)
    (uploads / "view_000.jpg").touch()
    monkeypatch.setattr(container.jobs, "_require_photo_count", lambda *_: None)
    new = asyncio.run(container.jobs.rebuild(job.id, {}))
    assert new.options.engine_options == {"sh_degree": 2, "rate": 0.5, "strategy": "default", "masks": False}
    with pytest.raises(BadOptionsError):
        container.jobs.resolve_options(engine="mine", engine_options={"gone": 1})


@pytest.mark.parametrize("chosen", [{"depth": 0.3, "invert": True}, {}])
def test_the_example_gets_its_settings(local, jobs_run_at_once, container, toolbox, photo, chosen):  # noqa: F811
    shutil.copytree(EXAMPLES / "relief", toolbox.engines_dir / "relief")
    toolbox.detect()
    container.toolbox = container.jobs._toolbox = toolbox
    container.jobs._builder = Builder(toolbox)
    seen = []
    run = toolbox.runner.run
    toolbox.runner.run = lambda command, *args, **more: seen.append(command) or run(command, *args, **more)
    reply = local.post(
        "/api/upload", files=[("files", ("a.jpg", photo(size=(320, 240)), "image/jpeg"))],
        data={"trainer": "relief", "detail": "light", "engine_options": json.dumps(chosen)},
    )
    job = reply.json()["job_id"]
    assert local.get(f"/api/status/{job}").json()["status"] == "ready"
    assert seen[0][-2:] == (["0.3", "--invert"] if chosen else ["--depth", "0.1"])
    model = container.settings.outputs_dir / job / "artifacts" / "model.glb"
    assert len(trimesh.load(model, force="mesh").faces) > 1000


def test_the_trainer_passes_them_on(engine, toolbox, tmp_path):  # noqa: F811
    import synthetic

    (engine.folder / "train.py").write_text("import sys\nprint(*sys.argv[4:])\nsys.exit(1)")
    synthetic.write_dataset(tmp_path / "work" / "dataset")
    trainer = CustomTrainer(engine, toolbox.runner, options={"sh_degree": 1})
    with pytest.raises(PipelineError, match="--sh=1 --rate 0.00001 default"):
        asyncio.run(trainer.train(tmp_path / "work" / "dataset", tmp_path / "model", 7000))
