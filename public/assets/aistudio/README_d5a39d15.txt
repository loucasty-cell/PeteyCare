PeteyCare Lab release audit and PeteyPlant handoff
Base repository: https://github.com/loucasty-cell/PeteyCare
Base commit: afe982ae1d114c66bd9f924296b4805b028d15ea

From your PeteyCare Lab checkout (not PeteyPlant), review and apply:
  git apply --check /path/to/peteycare-lab.patch
  git apply /path/to/peteycare-lab.patch

The patch includes the PostgreSQL release-audit fix, its integration test,
a read-only replay harness for the current PeteyPlant watering policy, and
the dataset/training/field-testing handoff plan. No database migration is
required for this patch. The plan does not deploy or provision integrations.

Do not train on the synthetic regression fixture. It tests decision logic only.
See DATASET_RELEASE_POLICY.md and docs/PETEYPLANT_HANDOFF.md after applying.
