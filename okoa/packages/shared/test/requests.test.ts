import { describe, expect, it } from 'vitest';
import {
  canCustomerCancel,
  canProviderAdvance,
  canProviderCancel,
  nextProviderStatus,
  providerTypesForRequest,
} from '../src/requests';

describe('request lifecycle', () => {
  it('walks the provider through each step in order', () => {
    const seen = [];
    let status = nextProviderStatus('accepted');
    while (status) {
      seen.push(status);
      status = nextProviderStatus(status);
    }
    expect(seen).toEqual(['en_route', 'arrived', 'in_progress', 'completed']);
  });

  it('refuses to skip steps', () => {
    expect(canProviderAdvance('accepted', 'arrived')).toBe(false);
    expect(canProviderAdvance('en_route', 'arrived')).toBe(true);
    expect(canProviderAdvance('completed', 'completed')).toBe(false);
  });

  it('limits cancellation windows', () => {
    expect(canCustomerCancel('searching')).toBe(true);
    expect(canCustomerCancel('in_progress')).toBe(false);
    expect(canProviderCancel('searching')).toBe(false);
    expect(canProviderCancel('arrived')).toBe(true);
  });
});

describe('providerTypesForRequest', () => {
  it('routes tyre problems to tyre services first', () => {
    expect(providerTypesForRequest('mechanic', 'flat_tyre')).toEqual(['tyre_service', 'mechanic']);
  });

  it('routes tows and fuel to a single provider type', () => {
    expect(providerTypesForRequest('tow')).toEqual(['tow_operator']);
    expect(providerTypesForRequest('fuel')).toEqual(['fuel_station']);
  });
});
