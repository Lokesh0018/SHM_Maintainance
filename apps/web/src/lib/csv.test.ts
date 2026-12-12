import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"']])).toBe('a,b\r\n"x,y","say ""hi"""\r\n');
  });
  it('neutralizes formula injection but keeps negative numbers', () => {
    expect(toCsv(['v'], [['=HYPERLINK("x")'], ['-250.00'], ['@cmd'], ['-x']])).toBe(
      'v\r\n"\'=HYPERLINK(""x"")"\r\n-250.00\r\n\'@cmd\r\n\'-x\r\n',
    );
  });
});
