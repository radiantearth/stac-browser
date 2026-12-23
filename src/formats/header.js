function isNumeric(value) {
  return /^\s*[-+]?(\d+([.,]\d*)?|[.,]\d+)([eE][-+]?\d+)?\s*$/.test(value);
}

/**
 * Guesses whether the first row is a header:
 * header cells are non-empty and unique, columns with numbers have no number in the first row.
 */
export function detectHeader(rows) {
  if (rows.length < 2) {
    return rows.length === 1 && rows[0].every(cell => cell.length > 0 && !isNumeric(cell));
  }
  const [header, ...data] = rows;
  if (header.some(cell => cell.trim().length === 0) || new Set(header).size !== header.length) {
    return false;
  }
  let votes = 0;
  for (let col = 0; col < header.length; col++) {
    const values = data.map(row => row[col]).filter(value => typeof value === 'string' && value.length > 0);
    if (values.length === 0) {
      continue;
    }
    const numeric = values.filter(isNumeric).length / values.length;
    if (isNumeric(header[col])) {
      votes--;
    }
    else if (numeric > 0.8) {
      votes++;
    }
    else {
      const lengths = values.map(v => v.length);
      const sameLength = lengths.every(l => l === lengths[0]);
      if (sameLength && header[col].length !== lengths[0]) {
        votes++;
      }
    }
  }
  return votes >= 0 && !header.some(isNumeric);
}
