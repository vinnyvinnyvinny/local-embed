// Compares the embeddings of two running services.
// Usage: node scripts/compare-embeddings.mjs http://localhost:9877 http://localhost:9878
// Run both on the same machine: different processors can round differently.
const [a, b] = process.argv.slice(2);
if (!a || !b) {
  console.error('Usage: node scripts/compare-embeddings.mjs URL URL');
  process.exit(2);
}

const TEXTS = [
  'Reset your password from the account settings page.',
  'Our office is closed on public holidays.',
  'Où se trouve la bibliothèque ?',
  '東京は日本の首都です。',
  'const total = items.reduce((sum, item) => sum + item.price, 0);',
  'x',
  'Invoices are emailed on the first of each month. '.repeat(20),
  'Databases store rows of information in tables. '.repeat(80),
];

async function embed(url) {
  const response = await fetch(new URL('/embed', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: TEXTS }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`${url}: ${body.error}`);
  return body.embeddings;
}

const [first, second] = [await embed(a), await embed(b)];
const similarity = first.map((vector, i) => vector.reduce((sum, value, j) => sum + value * second[i][j], 0));
const same = first.filter((vector, i) => vector.every((value, j) => value === second[i][j])).length;
console.log(`Identical: ${same} of ${TEXTS.length}. Lowest similarity: ${Math.min(...similarity).toFixed(5)}`);
process.exit(same === TEXTS.length ? 0 : 1);
