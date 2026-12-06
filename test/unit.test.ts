import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TASK_PREFIXES,
  SUPPORTED_DIMENSIONS,
  KNOWN_MODELS,
  DEFAULT_MODEL,
  modelByName,
  l2Normalize,
  truncateAndNormalize,
} from '../src/models.js';

// ── Task prefix logic ────────────────────────────────────────────────────────

describe('TASK_PREFIXES', () => {
  it('has the correct prefix for search_document', () => {
    assert.equal(TASK_PREFIXES['search_document'], 'search_document: ');
  });

  it('has the correct prefix for search_query', () => {
    assert.equal(TASK_PREFIXES['search_query'], 'search_query: ');
  });

  it('has the correct prefix for classification', () => {
    assert.equal(TASK_PREFIXES['classification'], 'classification: ');
  });

  it('has the correct prefix for clustering', () => {
    assert.equal(TASK_PREFIXES['clustering'], 'clustering: ');
  });

  it('covers exactly four task types', () => {
    assert.deepEqual(Object.keys(TASK_PREFIXES).sort(), [
      'classification',
      'clustering',
      'search_document',
      'search_query',
    ]);
  });
});

// ── Model registry ───────────────────────────────────────────────────────────

describe('modelByName', () => {
  it('returns the model for a known name', () => {
    const m = modelByName('nomic-embed-text-v1.5');
    assert.ok(m);
    assert.equal(m.name, 'nomic-embed-text-v1.5');
  });

  it('returns undefined for an unknown name', () => {
    assert.equal(modelByName('no-such-model'), undefined);
  });
});

describe('DEFAULT_MODEL', () => {
  it('is marked isDefault', () => {
    assert.equal(DEFAULT_MODEL.isDefault, true);
  });

  it('has matryoshka_dimensions including 768', () => {
    assert.ok(DEFAULT_MODEL.matryoshka_dimensions.includes(768));
  });

  it('has size_mb', () => {
    assert.ok(DEFAULT_MODEL.size_mb > 0);
  });
});

describe('KNOWN_MODELS', () => {
  it('has at least one model', () => {
    assert.ok(KNOWN_MODELS.length >= 1);
  });

  it('every model has required fields', () => {
    for (const m of KNOWN_MODELS) {
      assert.ok(m.name, 'name');
      assert.ok(m.xenova_id, 'xenova_id');
      assert.ok(m.size_mb > 0, 'size_mb');
      assert.ok(m.max_tokens > 0, 'max_tokens');
      assert.ok(m.dimensions > 0, 'dimensions');
      assert.ok(Array.isArray(m.matryoshka_dimensions), 'matryoshka_dimensions');
    }
  });
});

// ── Matryoshka truncation ────────────────────────────────────────────────────

describe('l2Normalize', () => {
  it('returns a unit vector', () => {
    const vec = [3, 4]; // magnitude 5
    const result = l2Normalize(vec);
    const norm = Math.sqrt(result.reduce((s, v) => s + v * v, 0));
    assert.ok(Math.abs(norm - 1.0) < 1e-9, `expected norm 1.0, got ${norm}`);
  });

  it('handles a zero vector without crashing', () => {
    const result = l2Normalize([0, 0, 0]);
    assert.deepEqual(result, [0, 0, 0]);
  });
});

describe('truncateAndNormalize', () => {
  const full768 = Array.from({ length: 768 }, (_, i) => Math.sin(i * 0.1));

  it('returns the requested number of dimensions', () => {
    for (const d of SUPPORTED_DIMENSIONS) {
      const result = truncateAndNormalize(full768, d);
      assert.equal(result.length, d, `expected ${d} dims`);
    }
  });

  it('L2-normalises the truncated vector', () => {
    const result = truncateAndNormalize(full768, 128);
    const norm = Math.sqrt(result.reduce((s, v) => s + v * v, 0));
    assert.ok(Math.abs(norm - 1.0) < 1e-9, `expected norm 1.0, got ${norm}`);
  });

  it('no-ops when dimensions equals vector length', () => {
    const vec = [0.6, 0.8]; // already unit-ish
    const result = truncateAndNormalize(vec, 2);
    assert.equal(result.length, 2);
  });
});

// ── Batch limit ──────────────────────────────────────────────────────────────

describe('batch limit boundary', () => {
  // This tests the validation constant used by the server.
  // The route enforces config.batchLimit (default 512).
  it('SUPPORTED_DIMENSIONS includes all Matryoshka sizes', () => {
    assert.deepEqual([...SUPPORTED_DIMENSIONS].sort((a, b) => a - b), [64, 128, 256, 512, 768]);
  });
});
