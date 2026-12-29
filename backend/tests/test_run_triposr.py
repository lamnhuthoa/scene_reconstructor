"""The launcher of TripoSR, without TripoSR."""

import sys
from types import ModuleType

import pytest

from app.pipeline.toolchain import SCRIPTS_DIR

sys.path.insert(0, str(SCRIPTS_DIR))
import run_triposr  # noqa: E402

LAYER = "image_tokenizer.model.encoder.layer.11."
NEW = "image_tokenizer.model.layers.11."


@pytest.mark.parametrize(
    ("old", "new"),
    [
        (LAYER + "attention.attention.query.weight", NEW + "attention.q_proj.weight"),
        (LAYER + "attention.attention.key.bias", NEW + "attention.k_proj.bias"),
        (LAYER + "attention.attention.value.weight", NEW + "attention.v_proj.weight"),
        (LAYER + "attention.output.dense.weight", NEW + "attention.o_proj.weight"),
        (LAYER + "intermediate.dense.weight", NEW + "mlp.fc1.weight"),
        (LAYER + "output.dense.bias", NEW + "mlp.fc2.bias"),
        (LAYER + "layernorm_before.weight", NEW + "layernorm_before.weight"),
        # Everything outside of the photo network keeps its name.
        ("image_tokenizer.model.embeddings.cls_token", "image_tokenizer.model.embeddings.cls_token"),
        ("backbone.output.dense.weight", "backbone.output.dense.weight"),
    ],
)
def test_the_weights_get_the_names_of_the_new_transformers(old, new):
    assert run_triposr.new_name(old) == new


@pytest.mark.parametrize("known", [LAYER + "output.dense.bias", NEW + "mlp.fc2.bias"])
def test_the_names_are_only_changed_when_they_do_not_fit(monkeypatch, known):
    class TSR:
        def state_dict(self):
            return {known: 0}

        def load_state_dict(self, weights, strict=True):
            self.loaded = weights

    system = ModuleType("tsr.system")
    system.TSR = TSR
    monkeypatch.setitem(sys.modules, "tsr", ModuleType("tsr"))
    monkeypatch.setitem(sys.modules, "tsr.system", system)
    run_triposr.rename_weights()
    model = TSR()
    model.load_state_dict({LAYER + "output.dense.bias": 1})
    assert model.loaded == {known: 1}
