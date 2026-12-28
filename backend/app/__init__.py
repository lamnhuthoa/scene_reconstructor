"""The backend. Importing it switches off usage reports of the libraries it uses.

The app promises that nothing is reported to anyone. ONNX Runtime, which checks photos and
finds the background, sends usage data to Microsoft since version 1.32, unless told not to
before it is loaded. Programs that the backend starts inherit these settings.
"""

import os

NO_REPORTS = {
    "ORT_DISABLE_TELEMETRY": "1",  # ONNX Runtime
    "HF_HUB_DISABLE_TELEMETRY": "1",  # Hugging Face, used by TripoSR and others
    "DO_NOT_TRACK": "1",  # what many other programs look for
}
os.environ.update(NO_REPORTS)
