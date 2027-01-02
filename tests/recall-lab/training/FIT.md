# Synthetic reranker training

Run from the repository root after synthetic feature generation.

```sh
python tests/recall-lab/training/fit.py .tmp/training
```

The local CPU environment uses Python 3.12.14, NumPy 2.3.5 and scikit-learn 1.8.0. Use a single process. The script limits native thread pools to one thread and sets seed 20261231. It reads only the two feature streams named `train-features.jsonl` and `dev-features.jsonl` and its own code and checkpoints. Supply only generated synthetic features. No corpus examples, user notes, held-out features, models or external services are needed.

Each JSON line contains a question's feature vectors `x`, binary training targets `y`, per-passage integer `cost` and integer `budget`. Only `x` enters the classifier. Training keeps all positives plus a seeded sample of up to twelve negatives per positive. Challengers additionally mine up to three high-scoring negatives per training question using the incumbent from their family. Duplicates increase a difficult example's weight. Each challenger trains from scratch. The second and third rounds also increase capacity, so changes cannot be attributed solely to mining. No development examples enter training.

| Round | Gradient boosting trees × depth | ReLU hidden widths | Epoch cap |
| ----- | ------------------------------- | ------------------ | --------- |
| 1     | 30 × 2                          | 12                 | 16        |
| 2     | 45 × 3                          | 20                 | 22        |
| 3     | 55 × 4                          | 20, 8              | 28        |

Development scoring sorts by estimated relevance, keeping input order for ties, and takes whole candidates that fit the remaining sum-of-costs budget. This **proxy** omits shared serialization overhead and measures neither abstention accuracy nor conversation coverage. The TypeScript writer evaluation determines actual delivery. The promotion rule maximizes complete answerable questions, then positive hits, then favors smaller serialized weights. Record paired wins and losses even for rejected challengers. A training advantage above five percentage points or a training gain with development decline is a diagnostic warning. Differences between synthetic domains can also create gaps. Development results guide choices and cannot establish generalization.

Each completed fit atomically writes an individual checkpoint under `fits/<manifest SHA-256>/`. Run the same command after interruption. Changes in code, input hashes, recorded versions or seed create a new directory. To verify a clean run, copy just the two feature streams to a fresh directory, run the same command there and compare the two `models.json` hashes.

- `fit.json` gives the manifest, all trials and chosen family champions. CPU and wall times cover fitting, sampling and mining. Prediction CPU per question averages three batched scikit-learn calls over development. Peak RSS is the process high-water mark on Linux. Model sizes count compact JSON bytes. Timings may vary.
- `models.json` contains both sets of weights and the name of the overall champion. For each tree, start at node zero and go left when the float32 feature is at most the threshold. Add terminal values to the ensemble bias. For the neural net, multiply each row vector by the layer weight matrix and add the corresponding bias, applying ReLU to hidden layers only. Apply sigmoid to either final logit.
- `parity.json` contains up to 32 synthetic feature vectors and expected probabilities from both scikit-learn estimators for testing TypeScript prediction. The Python export verifier additionally compares all development predictions against scikit-learn.
