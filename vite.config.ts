import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'
import { noCache } from './vite-plugin-no-cache'
import { firebaseSwPlugin } from './vite-plugin-firebase-sw'

/** Tell Laravel which host the browser used, so media URLs are not stuck on localhost:8000. */
function forwardBrowserHost(proxy) {
  proxy.on('proxyReq', (proxyReq, req) => {
    const host = req.headers.host
    if (!host) return
    proxyReq.setHeader('X-Forwarded-Host', host)
    proxyReq.setHeader('X-Forwarded-Proto', 'http')
    const port = String(host).split(':')[1]
    if (port) proxyReq.setHeader('X-Forwarded-Port', port)
  })
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), noCache(), firebaseSwPlugin()],
  // Residual Node `process.env` reads (logs, libraries) must not crash the browser.
  define: {
    'process.env': '{}',
  },
  // Expose both Vite and Expo-style public env keys to the client bundle.
  envPrefix: ['VITE_', 'EXPO_PUBLIC_'],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      // Prevent Vite from processing React Native entry point
      './App': resolve(__dirname, './src/App.tsx'),
      '../App': resolve(__dirname, './src/App.tsx'),
    },
  },
  // Explicitly exclude React Native files from being processed
  publicDir: 'public',
  root: '.',
  optimizeDeps: {
    force: true, // Force re-optimization
    include: ['firebase/app', 'firebase/messaging'],
    // Exclude React Native dependencies from optimization (not needed for web)
    exclude: [
      'react-native',
      'react-native-web',
      'react-native-vector-icons',
      'react-native-webrtc',
      'react-native-safe-area-context',
      'react-native-screens',
      'react-native-gesture-handler',
      'react-native-reanimated',
      '@react-navigation/native',
      '@react-navigation/native-stack',
      '@react-navigation/bottom-tabs',
      '@react-native-firebase/app',
      '@react-native-firebase/auth',
      '@react-native-firebase/messaging',
    ],
  },
  // Ignore React Native dependencies in build
  build: {
    commonjsOptions: {
      ignore: [
        'react-native',
        'react-native-web',
        'react-native-vector-icons',
        'react-native-webrtc',
      ],
    },
  },
  // Exclude React Native files from being scanned
  server: {
    port: 5173,
    host: '0.0.0.0', // Allow external connections (accessible from other devices on network)
    strictPort: false,
    fs: {
      allow: ['.', './src', './public'],
    },
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Last-Modified': new Date().toUTCString(),
      'ETag': '', // Disable ETag caching
      // Explicitly allow camera/mic for Create — some embeds inherit a locked policy.
      'Permissions-Policy': 'camera=(self), microphone=(self), display-capture=(self)',
    },
    // Don't force HMR to localhost — that blanks/breaks phone tabs on the LAN IP.
    // Vite will use the page hostname (e.g. 192.168.1.12) when opened from Oppo.
    hmr: {
      protocol: 'ws',
      clientPort: 5173,
    },
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        secure: false, // Allow self-signed certificates
        rewrite: (path) => path.replace(/^\/api/, '/api'),
        configure: forwardBrowserHost,
      },
      '/storage': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        secure: false,
        configure: forwardBrowserHost,
      },
    },
  },
})
