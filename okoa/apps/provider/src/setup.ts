import { configure } from '@okoa/mobile';

// Runs before anything else, including background tasks started by the OS.
configure({ app: 'provider', apiUrl: process.env.EXPO_PUBLIC_API_URL });
