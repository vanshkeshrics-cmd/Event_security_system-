// Parameterised PostgreSQL helper (Stage 1/3: attach Neon serverless driver).
// Always use $1, $2, ... parameter placeholders — never concatenate user input.

export async function query(_sql, _params = [], _env) {
  throw new Error('Database client not connected yet. Configure DATABASE_URL and install the Neon driver in Stage 1.');
}
