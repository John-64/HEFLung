# Model

Artifacts exported by `inference.ipynb` (`app_artifacts/`): `weights.npz`, `model_config.json`, `schema.json`, `inference_config.json`, `feature_ranges.json`, `demo_patients.json`, `reference_outputs.npz`, `manifest.json`.

Required to start the platform. After copying them, `pytest --slow` checks the plaintext and encrypted forward against `reference_outputs.npz`.
