import { describe, expect, it } from 'vitest';
import { supposedFact } from './ReflectStage';

describe('supposedFact casing', () => {
  it('lower-cases an ordinary function word that only opened the sentence', () => {
    expect(supposedFact("The counterparty's CFO has stated the deal is off.")).toBe("the counterparty's CFO has stated the deal is off.");
    expect(supposedFact('Their legal team wants a cap.')).toBe('their legal team wants a cap.');
    expect(supposedFact('A competitor offers the same terms.')).toBe('a competitor offers the same terms.');
    expect(supposedFact('Instead, the vendor holds the data.')).toBe('instead, the vendor holds the data.');
    expect(supposedFact('Now the term is five years.')).toBe('now the term is five years.');
  });

  it('keeps a name, "I", an acronym, an all-caps word or an internal capital as written', () => {
    expect(supposedFact("Northwind's account holds the data.")).toBe("Northwind's account holds the data.");
    expect(supposedFact('I have signed it.')).toBe('I have signed it.');
    expect(supposedFact("I'd already signed it.")).toBe("I'd already signed it.");
    expect(supposedFact('NDA terms apply.')).toBe('NDA terms apply.');
    expect(supposedFact('NeuralPath hosts the model.')).toBe('NeuralPath hosts the model.');
  });

  it('still handles the final full stop as before', () => {
    expect(supposedFact('The fee is waived.')).toBe('the fee is waived.');
    expect(supposedFact('The fee is waived')).toBe('the fee is waived.');
    expect(supposedFact('Northwind said "no."')).toBe('Northwind said "no".');
    expect(supposedFact('Is the fee waived?')).toBe('Is the fee waived?');
    expect(supposedFact('The fee is gone!')).toBe('the fee is gone!');
  });
});
