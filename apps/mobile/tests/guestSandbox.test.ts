import { expect, test } from '@jest/globals';
import { createGuestSandboxStore, shouldPersistState } from '../src/state/guestSandbox';

test('shouldPersistState strictly disables persistence for guest tier', () => {
  expect(shouldPersistState('guest')).toBe(false);
  expect(shouldPersistState('unpaired')).toBe(true);
  expect(shouldPersistState('paired')).toBe(true);
});

test('createGuestSandboxStore keeps demo data in memory and resets on auth change', () => {
  const store = createGuestSandboxStore();
  expect(store.getSnapshot().welcomeCapsuleOpened).toBe(false);
  expect(store.getSnapshot().dollState).toBe('idle');

  store.setDemoStatusCard({ emotion: 'cozy', note: '今晚风很轻' });
  store.setDollState('miss');
  store.markWelcomeCapsuleOpened();

  expect(store.getSnapshot().statusCard?.note).toBe('今晚风很轻');
  expect(store.getSnapshot().dollState).toBe('miss');
  expect(store.getSnapshot().welcomeCapsuleOpened).toBe(true);

  store.reset();
  expect(store.getSnapshot().statusCard).toBeNull();
  expect(store.getSnapshot().dollState).toBe('idle');
  expect(store.getSnapshot().welcomeCapsuleOpened).toBe(false);
});
