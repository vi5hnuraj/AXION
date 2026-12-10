import type { CardDetails, MaskedCard } from '@axion402/core';

export interface IssuedCard extends MaskedCard {
  /** The issuer's id for the card. We store this, never the number. */
  token: string;
}

export interface ChargeInput {
  pan: string;
  cvv: string;
  expMonth: number;
  expYear: number;
  amountCents: number;
  descriptor: string;
}

export interface ChargeResult {
  approved: boolean;
  reason: string;
}

/** A card issuer. Every implementation in this repo issues test cards only. */
export interface Issuer {
  readonly name: string;
  readonly testMode: boolean;
  /** Creates a single-use card limited to amountCents. Must be idempotent on idempotencyKey. */
  createCard(input: { idempotencyKey: string; amountCents: number; memo: string }): Promise<IssuedCard>;
  getCardDetails(token: string): Promise<CardDetails>;
  closeCard(token: string): Promise<void>;
  /** Runs a purchase against the issuer's simulator, as a merchant's checkout would. */
  simulateCharge(input: ChargeInput): Promise<ChargeResult>;
}
