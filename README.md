# # HEFLung: Homomorphic Encryption-Based Federated Learning for a Medical Digital Twin
HEFLung is the demonstration platform of the MSc thesis *Homomorphic Encryption-Based Federated Learning: Design and Evaluation of a Medical Digital Twin*. The Digital Twin predicts how the respiratory state of a mechanically ventilated patient evolves when the ventilator settings change.

<p align="center"> <img src="web/public/favicon.svg" alt="HEFLung logo" width="110"> </p>

The model is trained with federated learning, and inference runs only on encrypted data with CKKS: the hospital encrypts the patient state and the model weights, the model provider computes the prediction on the ciphertexts without being able to read either, and the hospital decrypts the result.

<p align="center">
    <img src="images/DigitalTwinCalcolato.png" alt="Digital Twin with the encrypted prediction" width="90%">
</p>

<p align="center">
    A privacy-preserving Digital Twin of mechanical ventilation, built with federated learning and homomorphic encryption.
</p>

## Notebooks
The notebooks produce the dataset, the trained models and the artifacts used by the platform. They can be run in Google Colab or in a local Jupyter environment.

Prerequisites:
- **MIMIC-IV v3.1**: database access (PhysioNet credentials and the required agreements);
- the database must be available either as a ZIP file on Google Drive (Colab) or as an extracted local directory.

Run the notebooks in this order, since each one relies on the outputs of the previous ones:
1. `01_dataset_transformation.ipynb`: builds the dataset of 4-hour transitions from MIMIC-IV;
2. `02_secure_aggregation.ipynb`: centralized training, plain FedAvg and FedAvg with CKKS aggregation;
3. `03_encrypted_inference.ipynb`: encrypted inference with encrypted weights (TenSEAL) and export of the platform artifacts.

Each notebook writes into its own subfolder of `processed/`, which is where the platform reads from.

## Installation
Python 3.11-3.13 and Node.js 20 or later. TenSEAL 0.3.18 ships wheels for macOS on Apple Silicon and Linux x86_64; on other systems a Linux container is needed.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cd web && npm install && cd ..
```

## Artifacts
The platform reads everything from `processed/`, with no copying step:
- `processed/03_encrypted_inference/app_artifacts/`: artifacts exported by notebook 03. Required to start the platform.
- `processed/02_secure_aggregation/` and `processed/03_encrypted_inference/`: optional files shown in the Notebook and Privacy pages (`test_results.csv`, `ckks_costs.csv`, `histories.json`, `config.json`, `inference_*.csv`).

The files in `processed/` come from the MIMIC-IV demo (ODbL). Outputs obtained from the full database must not be placed in the repository: their publication is subject to the PhysioNet policy, and `*.parquet`, `client_partition.csv` and `model_*.pt` are ignored by git.

At run time the platform also creates `.heflung/` (excluded from git, never publish it): the hospital secret key and the encrypted model held by the provider.

## Usage
```bash
./run.sh          # interface at http://127.0.0.1:8008
./run.sh dev      # development: interface at http://localhost:5173, reloaded on every save
```

Once the script has started, simply open the corresponding address in your browser to access the interface.

Ports, artifact and result folders and the maximum number of encrypted intervals are set in `config.env`; variables set in the terminal take precedence. Both services listen only on `127.0.0.1` and have no authentication: they are meant for local use.

The first encrypted run with a given key also encrypts the model weights (one ciphertext per parameter) and uploads them to the provider: this takes a few minutes and about 3.5 GB of disk, once, because the key is kept in `.heflung/hospital`. After that, each encrypted interval takes about a minute, regardless of the number of strategies compared.

## Tests
```bash
pytest            # artifacts, standardization, plaintext forward, encrypted protocol on a reduced network
pytest --slow     # also the encrypted forward of the full model, with encrypted weights (a few minutes)
```

## Screenshots

**Patient.** Configuration of the patient's initial conditions, including personal information, latest respiratory measurements, and current ventilator settings.

<p align="center">
    <img src="images/Paziente.png" alt="Patient page" width="90%">
</p>

**Digital Twin.** Overview of the patient's current respiratory status and configuration of the strategies to be compared.

<p align="center">
    <img src="images/DigitalTwinSenzaCalcolo.png" alt="Digital Twin before the encrypted computation" width="90%">
</p>

**Computation.** Progress of the encrypted simulation, from the encryption of the patient state to the decryption of the prediction.

<p align="center">
    <img src="images/DigitalTwinDuranteCalcolo.png" alt="Digital Twin during the encrypted computation" width="90%">
</p>

<p align="center">
    <img src="images/DigitalTwinDuranteCalcolo.png" alt="Digital Twin during the encrypted computation" width="90%">
</p>

**Simulation.** Predicted evolution of the patient's respiratory condition under the selected strategies, visualized through interactive graphs.

<p align="center">
    <img src="images/DigitalTwinGrafico.png" alt="Digital Twin before the encrypted computation" width="90%">
</p>

**Notebook.** Test-set evaluation metrics, validation curves, and model inputs, as generated by the experimental notebooks.

<p align="center">
    <img src="images/Notebook.png" alt="Notebook page" width="90%">
</p>

**Privacy.** Federated training across simulated hospitals, the encrypted inference protocol, and the information actually received by the server.

<p align="center">
    <img src="images/Privacy.png" alt="Privacy page: federated training" width="90%">
</p>

## Architecture
| Component | Role |
|---|---|
| `heflung.server_api` | Model provider: knows only the architecture and holds the weights encrypted; receives the public context and the ciphertexts, evaluates f_theta homomorphically and logs what it receives |
| `heflung.hospital_api` | Hospital: holds the data, the weights and the secret key, encrypts inputs and weights, decrypts, adds the residual connection, runs the simulation and serves the interface |
| `web/` | React + Tailwind interface, which talks only to the hospital |

```
.
├── src/
│   └── heflung/
│       ├── artifacts.py       # Loading and validation of model artifacts and results
│       ├── config.py          # Reading of config.env
│       ├── features.py        # Feature preprocessing, derived indices and OOD detection
│       ├── model.py           # Plaintext inference (f_theta, NumPy)
│       ├── simulator.py       # Autoregressive multi-strategy simulation
│       ├── labels.py          # Clinical variable labels
│       ├── crypto/
│       │   ├── client.py      # CKKS context and key, encryption of inputs and weights, decryption (hospital)
│       │   ├── server.py      # Encrypted model store and homomorphic evaluation (model provider)
│       │   └── wire.py        # Ciphertext serialization
│       ├── server_api.py      # Model provider API
│       └── hospital_api.py    # Hospital API
│
├── notebooks/                 # Research notebooks
├── dataset/                   # MIMIC-IV Clinical Database Demo v2.2
├── processed/                 # Notebook outputs (demo): dataset, trained models, results, app_artifacts/
├── references/                # Reference SQL files (mimic-code)
├── tests/                     # Consistency and correctness tests
├── images/                    # Screenshots
├── web/                       # Web interface
│
├── config.env                 # Environment configuration
└── run.sh                     # Application startup script
```

## Limitations
Research prototype, not clinically validated. The model is trained one step ahead and accumulates drift over long simulations; unobserved events (sedation, neuromuscular blockade) are not predicted; the response to the settings is learned from observational data, so settings far from those observed produce unreliable predictions. The threat model assumes an *honest-but-curious* server: it never sees the weights, the inputs or the outputs in the clear, but the weights are not protected from the hospital, which encrypts them.

## Info and credits
This project was developed as part of my MSc thesis in Computer Science at the University of Salerno.
- [PhysioNet: MIMIC-IV v3.1](https://physionet.org/content/mimiciv/3.1/): full database (access requires credentialed PhysioNet approval; not redistributed here);
- [PhysioNet: MIMIC-IV Clinical Database Demo v2.2](https://physionet.org/content/mimic-iv-demo/2.2/): open access, included in `dataset/`;
- [MIT-LCP: mimic-code](https://github.com/MIT-LCP/mimic-code/tree/303d26c): reference SQL files in `references/mimic-code/` (commit `303d26c`);
- [TenSEAL](https://github.com/OpenMined/TenSEAL): CKKS implementation used for encrypted aggregation and inference.

## Contributing
To contribute:
1. fork the repository;
2. create a new branch (`git checkout -b feature/YourFeatureName`);
3. commit your changes (`git commit -m 'Add some feature'`);
4. push the branch (`git push origin feature/YourFeatureName`);
5. open a pull request.

## License
This project is licensed under the MIT License, except where a different license is stated in a subfolder. See the `LICENSE` file for details.
