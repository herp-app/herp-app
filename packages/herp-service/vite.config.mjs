import { join } from 'node:path'
import viteFastify from '@fastify/vite/plugin'
import viteReact from '@vitejs/plugin-react'
import viteFastifyReact from '@fastify/react/plugin'


export default {
  root: join(import.meta.dirname, "src", 'addons', 'herpServiceUiAddon', ),
  plugins: [
    viteFastify(),
    viteReact({ts: true}),
    // viteFastifyReact({
    //   ts: true
    // }),
  ],
  server: {
    // Erlaube dem Dev-Server, auch außerhalb des Root zu lesen
    fs: {
      allow: [
        import.meta.dirname,
        process.cwd(),      // wichtiger Teil: Projektordner freigeben
      ],
    },
  },
}
