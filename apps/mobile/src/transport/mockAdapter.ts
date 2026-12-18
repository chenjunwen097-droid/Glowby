import {
  createApiClient,
  createMemoryTokenStorage,
  type ApiClient,
  type HttpTransport,
} from './apiClient';
import { createMockRealtimeClient, type RealtimeClient } from './realtimeClient';

export interface AppTransportBundle {
  apiClient: ApiClient;
  realtimeClient: RealtimeClient;
}

const defaultMockHttpTransport: HttpTransport = async (req) => {
  if (req.url.endsWith('/api/v1/health')) {
    return { status: 200, data: { status: 'ok', mode: 'mock' } };
  }
  return { status: 200, data: { ok: true } };
};

export function createMockTransport(): AppTransportBundle {
  const tokenStorage = createMemoryTokenStorage(null);
  const apiClient = createApiClient({
    baseUrl: 'https://mock.timemate.local',
    tokenStorage,
    transport: defaultMockHttpTransport,
    refreshTokens: async (refreshToken) => ({
      accessToken: `mock-access-${refreshToken}`,
      refreshToken,
    }),
  });
  const realtimeClient = createMockRealtimeClient();
  return { apiClient, realtimeClient };
}
