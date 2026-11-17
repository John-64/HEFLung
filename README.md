# HEFLung: A Privacy-Preserving Digital Twin via Homomorphic Encryption & Federated Learning
HEFLung is the demonstration platform of the MSc thesis *Homomorphic Encryption & Medical Digital Twin*. The Digital Twin predicts how the respiratory state of a mechanically ventilated patient evolves when the ventilator settings change. The model is trained with federated learning, and inference runs only on data encrypted with CKKS: the hospital encrypts the patient state, the model provider computes the prediction on the ciphertexts without being able to read it, and the hospital decrypts the result.

<p align="center">
    <img src="images/DigitalTwinCalcolato.png" alt="Digital Twin with the encrypted prediction" width="900">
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
1. `dataset_transformation.ipynb`: builds the dataset of 4-hour transitions from MIMIC-IV;
2. `federated_learning.ipynb`: centralized training, plain FedAvg and FedAvg with CKKS aggregation;
3. `inference.ipynb`: encrypted inference with TenSEAL and export of the platform artifacts.

## Installation

Python 3.11-3.13 and Node.js 20 or later. TenSEAL 0.3.18 ships wheels for macOS on Apple Silicon and Linux x86_64; on other systems a Linux container is needed.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cd web && npm install && cd ..
```

## Artifacts

- `modello/`: content of `MyDrive/federated_ckks/app_artifacts/`, produced by the inference notebook. Required to start the platform.
- `risultati/`: optional files shown in the Notebook and Privacy pages (`test_results.csv`, `ckks_costs.csv`, `histories.json`, `config.json`, `inference_*.csv`).

Both folders are excluded from the repository: the weights come from training on MIMIC-IV, and their publication is subject to the PhysioNet policy. MIMIC-IV data, `client_partition.csv` and the `model_*.pt` files must never be committed.

## Usage

```bash
./run.sh          # interface at http://127.0.0.1:8008
./run.sh dev      # development: interface at http://localhost:5173, reloaded on every save
```

Once the script has started, simply open the corresponding address in your browser to access the interface.

Ports, artifact and result folders and the maximum number of encrypted intervals are set in `config.env`; variables set in the terminal take precedence. Both services listen only on `127.0.0.1` and have no authentication: they are meant for local use.

Each encrypted interval takes about 1-1.5 minutes, regardless of the number of strategies compared.

## Tests

```bash
pytest            # artifacts, standardization, plaintext forward, encrypted protocol on a reduced network
pytest --slow     # also the encrypted forward of the full model (about 2 minutes)
```

## Screenshots

**Patient.** Starting state of the patient: demographic data, last respiratory measurements and current ventilator settings.

<p align="center">
    <img src="images/Paziente.png" alt="Patient page" width="900">
</p>

**Digital Twin.** Current state of the patient, the strategies to compare and the encrypted computation, before, during and after the run.

<p align="center">
    <img src="images/DigitalTwinSenzaCalcolo.png" alt="Digital Twin before the encrypted computation" width="900">
</p>
<p align="center">
    <img src="images/DigitalTwinDuranteCalcolo.png" alt="Digital Twin during the encrypted computation" width="900">
</p>

**Privacy.** Federated training across simulated hospitals, the encrypted inference protocol and what the server actually receives.

<p align="center">
    <img src="images/Privacy.png" alt="Privacy page: federated training" width="900">
</p>
<p align="center">
    <img src="images/PrivacyServer.png" alt="Privacy page: what the server sees" width="900">
</p>

**Notebook.** Test-set accuracy, validation curves and model inputs, as produced by the notebooks.

<p align="center">
    <img src="images/Notebook.png" alt="Notebook page" width="900">
</p>

## Architecture

| Component | Role |
|---|---|
| `heflung.server_api` | Model provider: holds the weights, receives the public context and the ciphertexts, evaluates f_theta homomorphically and logs what it receives |
| `heflung.hospital_api` | Hospital: holds the data and the secret key, encrypts, decrypts, adds the residual connection, runs the simulation and serves the interface |
| `web/` | React + Tailwind interface, which talks only to the hospital |

```
.
├── src/
│   └── heflung/
│       ├── artifacts.py       # Loading and validation of model artifacts
│       ├── features.py        # Feature preprocessing, derived indices and OOD detection
│       ├── model.py           # Plaintext inference (f_theta, NumPy)
│       ├── simulator.py       # Autoregressive multi-strategy simulation
│       ├── labels.py          # Clinical variable labels and metadata
│       ├── crypto/
│       │   ├── client.py      # CKKS encryption and decryption
│       │   ├── evaluator.py   # Homomorphic model evaluation
│       │   └── format.py      # Ciphertext serialization and format handling
│       └── api/
│           ├── server.py      # Model provider API
│           └── hospital.py    # Hospital API
│
├── modello/                   # Model artifacts (not included)
├── risultati/                 # Experimental results (not included)
├── notebooks/                 # Research and experimental notebooks
├── tests/                     # Consistency and correctness tests
├── images/                    # Screenshots and visual assets
├── web/                       # Web interface
│
├── latex_report/              # LaTeX source files for the thesis report
├── latex_reproduction/        # LaTeX source files for experimental reproduction
│
├── REPORT - CORROSION 1.pdf
├── NARRATIVE - CORROSION 1.pdf
├── PRESENTATION - CORROSION 1.pdf
│
├── config.env                 # Environment configuration
└── run.sh                     # Application startup script
```



## Limitations
Research prototype, not clinically validated. The model is trained one step ahead and accumulates drift over long simulations; unobserved events (sedation, neuromuscular blockade) are not predicted; the response to the settings is learned from observational data, so settings far from those observed produce unreliable predictions. The threat model assumes an *honest-but-curious* server; the weights are not protected from the hospital.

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