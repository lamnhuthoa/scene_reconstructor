"""Finding graphics cards, choosing one, and handing the choice to every program."""

import asyncio
import json
import sys
from contextlib import suppress

import pytest

from app.domain.device import Device
from app.domain.engine import JobOptions, PhotoModel
from app.domain.errors import PipelineError
from app.pipeline import devices, photo_models, toolchain
from app.pipeline.process import ProcessRunner
from app.pipeline.trainers import BrushTrainer
from test_custom_engines import BASE, add

A3000 = Device("cuda:0", "NVIDIA RTX A3000 Laptop GPU", 6 * 1024**3)
A6000 = Device("cuda:1", "NVIDIA RTX A6000", 48 * 1024**3)
IRIS = Device("gpu:0", "Intel(R) Iris(R) Xe Graphics", integrated=True)
RADEON = Device("gpu:0", "AMD Radeon RX 7800 XT")
CPU = Device("cpu", "Test CPU", cores=4)
# Kept from before conftest.py replaces it.
find_devices = devices.find_devices


@pytest.fixture
def smi(monkeypatch, program, tmp_path):
    """A computer whose nvidia-smi says this."""
    monkeypatch.setattr(devices, "_other_cards", lambda: iter(()))
    monkeypatch.delenv("CUDA_VISIBLE_DEVICES", raising=False)

    def says(text, code=0):
        path = program(tmp_path / "smi", "nvidia-smi", f"import sys; print({text!r}); sys.exit({code})")
        monkeypatch.setattr(devices.shutil, "which", lambda name: path if name == "nvidia-smi" else None)

    return says


TWO = "0, GPU-aaa1, 6144, NVIDIA RTX A3000 Laptop GPU\n1, GPU-bbb2, 49140, NVIDIA RTX A6000"


def test_nvidia_cards_are_listed_with_their_memory(smi):
    smi(TWO)
    first, second, last = find_devices()
    assert first == A3000
    assert (second.id, second.memory_bytes) == ("cuda:1", 49140 * 1024**2)
    assert (last.id, last.is_cpu) == ("cpu", True) and last.name and last.cores >= 1


@pytest.mark.parametrize(
    ("allowed", "ids"),
    [("1", ["cuda:1"]), ("GPU-bbb", ["cuda:1"]), ("0,1", ["cuda:0", "cuda:1"]), ("", []), ("-1", [])],
)
def test_cards_kept_for_other_work_are_not_offered(smi, monkeypatch, allowed, ids):
    smi(TWO)
    monkeypatch.setenv("CUDA_VISIBLE_DEVICES", allowed)
    assert [device.id for device in find_devices()] == [*ids, "cpu"]


def test_a_card_that_is_too_busy_to_answer_is_still_there(smi):
    smi("out of memory", code=9)
    assert [d.id for d in find_devices((A3000, CPU))] == ["cuda:0", "cpu"]
    assert [d.id for d in find_devices()] == ["cpu"]
    smi("")  # it answered that there is none
    assert [d.id for d in find_devices((A3000, CPU))] == ["cpu"]


def test_memory_that_the_driver_does_not_tell_is_left_out(smi):
    smi("0, GPU-1, [N/A], NVIDIA GH200")
    assert find_devices()[0] == Device("cuda:0", "NVIDIA GH200")


def card(root, number, vendor, **files):
    folder = root / f"card{number}" / "device"
    folder.mkdir(parents=True)
    (root / f"card{number}-DP-1").mkdir()
    for name, text in {"vendor": vendor, **files}.items():
        (folder / name).write_text(text + "\n")


@pytest.mark.skipif(sys.platform != "linux", reason="reads the folders of Linux")
def test_cards_of_other_makers_are_found_on_linux(tmp_path, monkeypatch):
    monkeypatch.setattr(devices, "_DRM", tmp_path)
    monkeypatch.setattr(devices.shutil, "which", lambda _: None)
    card(tmp_path, 0, "0x8086")
    card(tmp_path, 1, "0x1002", product_name="AMD Radeon RX 7800 XT", mem_info_vram_total="17163091968")
    card(tmp_path, 2, "0x1a03")  # the display of a server
    found = find_devices()
    # The separate card comes first.
    assert [(d.id, d.name, d.memory_bytes) for d in found[:-1]] == [
        ("gpu:0", "AMD Radeon RX 7800 XT", 17163091968),
        ("gpu:1", "Intel graphics card", None),
    ]


@pytest.mark.parametrize("answer", ["", "null", "[1]", '[{"Name": null}]'])
def test_an_odd_answer_of_windows_does_no_harm(monkeypatch, answer):
    monkeypatch.setattr(devices.sys, "platform", "win32")
    monkeypatch.setattr(devices, "_nvidia_cards", lambda: [A3000])
    monkeypatch.setattr(devices, "processor", lambda: CPU)
    monkeypatch.setattr(devices.shutil, "which", lambda name: name)
    monkeypatch.setattr(devices, "_run", lambda *_: answer)
    assert [d.id for d in find_devices()] == ["cuda:0", "cpu"]


def test_windows_lists_every_card_once(monkeypatch):
    listed = [
        {"Name": "Intel(R) Iris(R) Xe Graphics", "PNPDeviceID": r"PCI\VEN_8086&DEV_9A60"},
        {"Name": "NVIDIA RTX A3000 Laptop GPU", "PNPDeviceID": r"PCI\VEN_10DE&DEV_24B9"},
        {"Name": "Remote Display", "PNPDeviceID": r"ROOT\DISPLAY\0000"},
    ]
    monkeypatch.setattr(devices.sys, "platform", "win32")
    monkeypatch.setattr(devices, "_nvidia_cards", lambda: [A3000])
    monkeypatch.setattr(devices, "processor", lambda: CPU)
    monkeypatch.setattr(devices.shutil, "which", lambda name: name)
    monkeypatch.setattr(devices, "_run", lambda *_: json.dumps(listed))
    assert [(d.id, d.name) for d in find_devices()] == [
        ("cuda:0", "NVIDIA RTX A3000 Laptop GPU"), ("gpu:0", "Intel(R) Iris(R) Xe Graphics"), ("cpu", "Test CPU"),
    ]


NAME = "CUBECL_WGPU_DEFAULT_DEVICE"


@pytest.mark.parametrize(
    ("found", "choices"),
    [
        ((CPU,), {"cpu": "Cpu"}),
        ((A3000, IRIS, CPU), {"cuda:0": "DiscreteGpu(0)", "gpu:0": "IntegratedGpu(0)", "cpu": "Cpu"}),
        ((A3000, A6000, CPU), {"cuda:0": "DiscreteGpu(0)", "cuda:1": "DiscreteGpu(1)", "cpu": "Cpu"}),
        ((RADEON, CPU), {"gpu:0": None, "cpu": "Cpu"}),
        # Two separate cards of different makers cannot be told apart.
        ((A3000, RADEON, CPU), {"cuda:0": "DiscreteGpu(0)", "cpu": "Cpu"}),
    ],
)
def test_brush_is_told_the_card(found, choices):
    assert {i: env.get(NAME) for i, env in devices.brush_choices(found).items()} == choices


def test_brush_needs_a_stand_in_to_use_the_processor(monkeypatch):
    monkeypatch.setattr(devices, "_has_software_vulkan", lambda: False)
    assert list(devices.brush_choices((A3000, CPU))) == ["cuda:0"]


def test_brush_tells_what_it_used(tmp_path, program):
    from test_pipeline import synthetic

    synthetic.write_dataset(tmp_path / "work" / "dataset")
    line = 'INFO  cubecl_wgpu::runtime] Using adapter AdapterInfo { name: "%s", vendor: 1, device: 0, device_type: %s, driver: "x" }'

    def used(name, kind, device=None):
        path = program(tmp_path / "bin", "brush", f"print({line % (name, kind)!r})")
        trainer = BrushTrainer(path, "--steps", ProcessRunner(), device)
        return asyncio.run(trainer.train(tmp_path / "work" / "dataset", tmp_path / "model", 7))

    assert used("NVIDIA RTX A3000", "DiscreteGpu", A3000) == Device("cuda:0", "NVIDIA RTX A3000")
    assert used("AMD Radeon", "DiscreteGpu") == Device("gpu:0", "AMD Radeon")
    assert used("llvmpipe (LLVM 20)", "Cpu") == Device("cpu", "")


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("COLMAP 4.2.1 (Commit Unknown on Unknown without GPU support, std hash maps)", False),
        ("COLMAP 3.9.1 (Commit abc on 2024-01-01 without CUDA)", False),
        ("COLMAP 3.9.1 (Commit abc on 2024-01-01 with CUDA)", True),
        ("  --image_path arg", None),
    ],
)
def test_colmap_says_whether_it_can_use_a_card(text, expected):
    assert toolchain.colmap_uses_gpu(text) is expected


class Recorder(ProcessRunner):
    """Runs nothing, and keeps what would have run."""

    def __init__(self):
        super().__init__()
        self.calls = []

    async def run(self, command, step, *, env=None, **_):
        self.calls.append((command, env or {}))


@pytest.fixture
def workshop(container, tmp_path, monkeypatch, program):
    """An app with everything installed, on a computer with these devices."""
    ai = tmp_path / "ai"
    for folder, script in (("3dgrut", "train.py"), ("triposr", "run.py")):
        program(ai / folder / ".venv" / "bin", "python", "print('1|Some card')")
        (ai / folder / script).touch()
    monkeypatch.setattr(toolchain, "find_colmap", lambda _: "colmap")
    monkeypatch.setattr(toolchain, "find_brush", lambda: "brush")
    monkeypatch.setattr(toolchain, "help_text", lambda _: "COLMAP 4 (with CUDA) --total-train-iters")
    box = container.toolbox
    box.runner, box.pipeline_dir, box.engines_dir = Recorder(), ai, tmp_path / "engines"
    add(box.engines_dir, "own", BASE, train="")
    add(box.engines_dir, "needy", BASE.replace('"mine"', '"needy"') + "needs_cuda = true\n", train="")

    def look(*found):
        monkeypatch.setattr(devices, "find_devices", lambda known=(): found)
        box.detect()
        return box.current

    return look


def offered(tools):
    return {engine.id: engine.devices for engine in tools.engines if engine.available}


def test_every_engine_lists_the_devices_it_can_use(workshop):
    assert offered(workshop(A3000, IRIS, CPU)) == {
        "3dgut": ("cuda:0",),
        "brush": ("cuda:0", "gpu:0", "cpu"),
        "mine": ("cuda:0", "cpu"),
        "needy": ("cuda:0",),
        "triposr": ("cuda:0", "cpu"),
    }


def test_without_a_card_only_the_processor_is_left(workshop, container):
    for python in container.toolbox.pipeline_dir.glob("*/.venv/bin/python_program.py"):
        python.write_text("print('0|')")
    tools = workshop(CPU)
    assert offered(tools) == {"brush": ("cpu",), "mine": ("cpu",), "triposr": ("cpu",)}
    assert "needs an NVIDIA GPU" in tools.trainers[0].reason


def test_a_card_that_pytorch_cannot_use_is_not_offered_for_it(workshop, container):
    for python in container.toolbox.pipeline_dir.glob("*/.venv/bin/python_program.py"):
        python.write_text("print('0|')")
    tools = workshop(A3000, CPU)
    assert "PyTorch of 3DGRUT cannot use" in tools.trainers[0].reason
    assert offered(tools)["triposr"] == ("cpu",)
    assert offered(tools)["brush"] == ("cuda:0", "cpu")


def test_a_card_is_known_without_nvidia_smi(workshop):
    tools = workshop(CPU)
    assert [device.id for device in tools.devices] == ["cuda:0", "cpu"]
    assert offered(tools)["3dgut"] == ("cuda:0",)


def test_the_choice_reaches_every_program(workshop, container, tmp_path):
    tools, calls = workshop(A3000, A6000, CPU), container.toolbox.runner.calls
    from test_pipeline import synthetic

    dataset = tmp_path / "work" / "dataset"
    synthetic.write_dataset(dataset)

    def environment(engine, device):
        calls.clear()
        part = tools.trainer(engine, tools.chosen_device(engine, device))
        with suppress(PipelineError):  # nothing ran, so there is no result
            asyncio.run(part.train(dataset, tmp_path / "model", 7000))
        return calls[0][1]

    second = {"CUDA_DEVICE_ORDER": "PCI_BUS_ID", "CUDA_VISIBLE_DEVICES": "1"}
    assert environment("3dgut", "cuda:1").items() >= second.items()
    assert environment("mine", "cuda:1").items() >= second.items()
    assert environment("mine", "cpu")["CUDA_VISIBLE_DEVICES"] == "-1"
    assert environment("brush", "cuda:1")[NAME] == "DiscreteGpu(1)"
    assert environment("brush", "cpu")[NAME] == "Cpu"
    # Nobody chose: every program finds the best one by itself, as before.
    for engine in ("3dgut", "mine", "brush"):
        assert not {NAME, "CUDA_VISIBLE_DEVICES"} & {*environment(engine, "auto")}

    for device, gpu, visible in (("cuda:1", "1", "1"), ("cpu", "0", "-1"), ("auto", "1", None)):
        calls.clear()
        solver = tools.camera_solver(tools.chosen_device("brush", device))
        with suppress(PipelineError):  # nothing ran
            asyncio.run(solver.solve(dataset, "sift"))
        command, env = calls[0]
        assert command[command.index("--FeatureExtraction.use_gpu") + 1] == gpu
        assert env.get("CUDA_VISIBLE_DEVICES") == visible

    calls.clear()
    with pytest.raises(PipelineError):
        builder = tools.model_builder("triposr", tools.chosen_device("triposr", "cpu"))
        asyncio.run(builder.build(tmp_path / "a.png", tmp_path, 100))
    assert calls[0][1]["CUDA_VISIBLE_DEVICES"] == "-1"


def test_what_was_used_is_not_guessed(workshop):
    tools = workshop(A3000, CPU)
    name = lambda engine, device="auto": tools.name_of(  # noqa: E731
        tools.used_device(engine, tools.chosen_device(engine, device))
    )
    assert name("3dgut") == name("triposr") == A3000.name
    assert name("triposr", "cpu") == "Test CPU"
    assert tools.used_device("mine", None).id == "unknown" and name("mine") is None
    assert name("mine", "cuda:0") == A3000.name


def test_only_the_operator_learns_what_is_in_the_computer(workshop, local, remote):
    workshop(A3000, CPU)
    health = local.get("/health").json()
    assert health["devices"] == [
        {"id": "cuda:0", "kind": "gpu", "name": A3000.name, "memory_bytes": 6 * 1024**3, "cores": None},
        {"id": "cpu", "kind": "cpu", "name": "Test CPU", "memory_bytes": None, "cores": 4},
    ]
    assert health["engines"]["trainers"][0]["devices"] == ["cuda:0"]
    visitor = remote.get("/health").json()
    assert visitor["devices"] == [] and visitor["engines"]["trainers"][0]["devices"] == []


def test_the_device_of_a_build(workshop, container, local, photo, configure):
    """It can be chosen, is kept for the next build of the photos, and dropped when it is gone."""
    workshop(A3000, CPU)
    configure(max_active_jobs=20)
    container.jobs.start = lambda _: None

    def send(**data):
        files = [("files", (f"{i}.jpg", photo(), "image/jpeg")) for i in range(3)]
        return local.post("/api/upload", files=files, data=data)

    def device_of(reply):
        assert reply.status_code == 200, reply.text
        return container.jobs.get(reply.json()["job_id"]).options.device

    refused = send(trainer="3dgut", device="cpu")
    assert (refused.status_code, "cuda:0" in refused.json()["detail"]) == (400, True)
    assert send(trainer="brush", device="cuda:7").status_code == 400
    assert device_of(send(trainer="brush")) == device_of(send(trainer="brush", device="")) == "auto"
    first = send(trainer="brush", device="cpu")
    assert device_of(first) == "cpu"

    rebuild = f"/api/jobs/{first.json()['job_id']}/rebuild"
    assert device_of(local.post(rebuild, json={})) == "cpu"
    assert device_of(local.post(rebuild, json={"device": "cuda:0"})) == "cuda:0"
    assert device_of(local.post(rebuild, json={"device": "auto"})) == "auto"
    # 3DGUT cannot use the processor. That was not asked for, so it is no reason to refuse.
    assert device_of(local.post(rebuild, json={"engine": "3dgut"})) == "auto"
    assert local.post(rebuild, json={"engine": "3dgut", "device": "cpu"}).status_code == 400


def test_a_card_that_is_gone_when_the_build_starts_is_explained(workshop):
    tools = workshop(CPU)
    with pytest.raises(PipelineError, match='Brush cannot compute on "gpu:0" here. Ready: cuda:0, cpu'):
        tools.chosen_device("brush", "gpu:0")
    assert JobOptions().device == "auto"


def test_triposg_needs_a_card(tmp_path, program):
    folder = tmp_path / "triposg"
    program(folder / ".venv" / "bin", "python", "")
    (folder / "scripts").mkdir()
    (folder / "scripts" / "inference_triposg.py").touch()
    assert "NVIDIA GPU" in photo_models.missing_reason(PhotoModel.TRIPOSG, folder, False)
    assert photo_models.missing_reason(PhotoModel.TRIPOSG, folder, True) is None
