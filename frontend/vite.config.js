import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [
        react(),
        {
            name: 'configure-response-headers',
            configureServer: (server) => {
                server.middlewares.use((_req, res, next) => {
                    // `credentialless` still provides cross-origin isolation
                    // (so the Gaussian-splat viewer keeps its SharedArrayBuffer)
                    // but blocks frames of other servers, except those with the
                    // attribute `credentialless`, as ViserStage has.
                    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
                    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
                    next();
                });
            },
        },
    ],
    test: {
        environment: 'jsdom',
        setupFiles: './src/test/setup.ts',
        // Longer than several waits in one test, so that a wait ends with its own message.
        testTimeout: 15_000,
    },
    assetsInclude: ['**/*.obj', '**/*.mtl', '**/*.glb', '**/*.ply', '**/*.splat'],
    server: {
        port: 5173,
        proxy: {
            '/api': {
                target: 'http://localhost:8002',
                changeOrigin: true,
            },
            '/health': {
                target: 'http://localhost:8002',
                changeOrigin: true,
            },
            '/outputs': {
                target: 'http://localhost:8002',
                changeOrigin: true,
            },
        },
    },
});
