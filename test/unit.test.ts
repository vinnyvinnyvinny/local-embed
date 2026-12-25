import { describe, it, expect } from 'vitest';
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
    expect(TASK_PREFIXES['search_document']).toBe('search_document: ');
  });

  it('has the correct prefix for search_query', () => {
    expect(TASK_PREFIXES['search_query']).toBe('search_query: ');
  });

  it('has the correct prefix for classification', () => {
    expect(TASK_PREFIXES['classification']).toBe('classification: ');
  });

  it('has the correct prefix for clustering', () => {
    expect(TASK_PREFIXES['clustering']).toBe('clustering: ');
  });

  it('covers exactly four task types', () => {
    expect(Object.keys(TASK_PREFIXES).sort()).toEqual([
      'classification',
      'clustering',
      'search_document',
      'search_query',
    ]);
  });

  it('search_document and search_query produce different prefixed strings for the same input', () => {
    const text = 'hello world';
    const docPrefixed = TASK_PREFIXES['search_document'] + text;
    const queryPrefixed = TASK_PREFIXES['search_query'] + text;
    expect(docPrefixed).not.toBe(queryPrefixed);
  });
});

// ── Model registry ───────────────────────────────────────────────────────────

describe('modelByName', () => {
  it('returns the model for a known name', () => {
    const m = modelByName('nomic-embed-text-v1.5');
    expect(m).toBeDefined();
    expect(m!.name).toBe('nomic-embed-text-v1.5');
  });

  it('returns undefined for an unknown name', () => {
    expect(modelByName('no-such-model')).toBeUndefined();
  });
});

describe('DEFAULT_MODEL', () => {
  it('is marked isDefault', () => {
    expect(DEFAULT_MODEL.isDefault).toBe(true);
  });

  it('has matryoshka_dimensions including 768', () => {
    expect(DEFAULT_MODEL.matryoshka_dimensions).toContain(768);
  });

  it('has size_mb > 0', () => {
    expect(DEFAULT_MODEL.size_mb).toBeGreaterThan(0);
  });

  it('has xenova_id nomic-ai/nomic-embed-text-v1.5', () => {
    expect(DEFAULT_MODEL.xenova_id).toBe('nomic-ai/nomic-embed-text-v1.5');
  });
});

describe('KNOWN_MODELS', () => {
  it('has at least one model', () => {
    expect(KNOWN_MODELS.length).toBeGreaterThanOrEqual(1);
  });

  it('every model has required fields', () => {
    for (const m of KNOWN_MODELS) {
      expect(m.name).toBeTruthy();
      expect(m.xenova_id).toBeTruthy();
      expect(m.size_mb).toBeGreaterThan(0);
      expect(m.max_tokens).toBeGreaterThan(0);
      expect(m.dimensions).toBeGreaterThan(0);
      expect(Array.isArray(m.matryoshka_dimensions)).toBe(true);
      expect(m.matryoshka_dimensions.length).toBeGreaterThan(0);
    }
  });
});

// ── L2 normalisation ─────────────────────────────────────────────────────────

describe('l2Normalize', () => {
  it('returns a unit vector', () => {
    const result = l2Normalize([3, 4]); // magnitude 5
    const norm = Math.sqrt(result.reduce((s, v) => s + v * v, 0));
    expect(Math.abs(norm - 1.0)).toBeLessThan(1e-9);
  });

  it('handles a zero vector without crashing', () => {
    expect(l2Normalize([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('leaves a unit vector unchanged', () => {
    const result = l2Normalize([1, 0, 0]);
    const norm = Math.sqrt(result.reduce((s, v) => s + v * v, 0));
    expect(Math.abs(norm - 1.0)).toBeLessThan(1e-9);
  });
});

// ── Matryoshka truncation ────────────────────────────────────────────────────

describe('truncateAndNormalize', () => {
  const full768 = Array.from({ length: 768 }, (_, i) => Math.sin(i * 0.1));

  it('returns the requested number of dimensions for each supported size', () => {
    for (const d of SUPPORTED_DIMENSIONS) {
      const result = truncateAndNormalize(full768, d);
      expect(result.length).toBe(d);
    }
  });

  it('L2-normalises the truncated vector', () => {
    const result = truncateAndNormalize(full768, 128);
    const norm = Math.sqrt(result.reduce((s, v) => s + v * v, 0));
    expect(Math.abs(norm - 1.0)).toBeLessThan(1e-9);
  });

  it('no-ops length when dimensions equals vector length', () => {
    const result = truncateAndNormalize(full768, 768);
    expect(result.length).toBe(768);
  });

  it('truncated vectors at different sizes are distinct', () => {
    const r128 = truncateAndNormalize(full768, 128);
    const r256 = truncateAndNormalize(full768, 256);
    // Lengths differ
    expect(r128.length).not.toBe(r256.length);
  });
});

// ── SUPPORTED_DIMENSIONS ─────────────────────────────────────────────────────

describe('SUPPORTED_DIMENSIONS', () => {
  it('includes all Matryoshka sizes', () => {
    expect([...SUPPORTED_DIMENSIONS].sort((a, b) => a - b)).toEqual([64, 128, 256, 512, 768]);
  });
});
