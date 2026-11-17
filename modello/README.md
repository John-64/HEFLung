# Modello

Copiare qui il contenuto di `MyDrive/federated_ckks/app_artifacts/`: `weights.npz`, `model_config.json`, `schema.json`, `inference_config.json`, `feature_ranges.json`, `demo_patients.json`, `reference_outputs.npz`, `manifest.json`.

Senza questi file l'app non si avvia. Dopo la copia conviene eseguire `pytest --slow`, che confronta il forward in chiaro e quello cifrato con `reference_outputs.npz`.
