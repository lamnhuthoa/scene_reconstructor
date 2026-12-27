import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
    base: process.env.GITHUB_PAGES ? '/scene_reconstructor/' : '/',
    plugins: [
        react(),
        {
            name: 'configure-response-headers',
            configureServer: (server) => {
                server.middlewares.use((_req, res, next) => {
                    // `credentialless` still provides cross-origin isolation
                    // (so the Gaussian-splat viewer keeps its SharedArrayBuffer)
                    // but lets us iframe third-party pages such as the
                    // NVIDIA viser GUI on :8080, which doesn't ship CORP headers.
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
