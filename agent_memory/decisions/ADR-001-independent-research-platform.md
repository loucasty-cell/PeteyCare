# ADR-001: PeteyCare Lab as an Independent Botanical Data Engineering & ML Platform

- **Date**: 2026-11-28
- **Status**: Accepted

## Context
PeteyCare originally stored annotation datasets only in browser IndexedDB and volatile Express RAM, mixed synthetic fixtures with real records, and contained unsupported soil stratigraphy constants.

## Decision
1. Establish **PeteyCare Lab** as a standalone research platform backed by **Cloud SQL PostgreSQL (Drizzle ORM)** with 13 normalized Bronze/Silver/Gold tables and Firebase Authentication for human researchers.
2. Treat **PeteyPlant** strictly as a downstream consumer via versioned, leakage-audited JSONL manifests (`petey-lens-1`) and portable model artifacts (ONNX).
3. Enforce proposal-only MCP agent governance (`HUMAN_APPROVAL_REQUIRED`), optimistic concurrency (`expectedRevision`), and immutable `annotation_revisions` audit logs.
4. Provide a clean Python/FastAPI/Parquet/DuckDB/PyTorch/MLflow/Docker Compose worker blueprint under `ml_backend/` for 100k–1M scale ingestion, multi-stage deduplication, and GPU training without coupling to PeteyPlant.
