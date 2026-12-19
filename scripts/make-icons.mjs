// Makes every app icon from assets/icon.svg: the home-screen web app icons (public/icons)
// and the iPhone app icon and launch screen (ios/). Run: node scripts/make-icons.mjs
import sharp from 'sharp'
import { readFileSync } from 'node:fs'

const svg = readFileSync(new URL('../assets/icon.svg', import.meta.url))
const navy = '#10284a'
// Apple rejects app icons with transparency, so every PNG is flattened onto the navy background.
const icon = (size, out, pad = 0) =>
  sharp(svg, { density: 300 })
    .resize(size - pad * 2, size - pad * 2)
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: navy })
    .flatten({ background: navy })
    .removeAlpha()
    .png()
    .toFile(out)

await icon(180, 'public/icons/apple-touch-icon.png')
await icon(192, 'public/icons/icon-192.png')
await icon(512, 'public/icons/icon-512.png')
await icon(512, 'public/icons/icon-maskable-512.png', 52) // Android crops maskable icons to a circle
await icon(1024, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')

// Launch screen: the icon mark centred on navy.
const mark = await sharp(svg, { density: 300 }).resize(640, 640).png().toBuffer()
for (const n of ['', '-1', '-2']) {
  await sharp({ create: { width: 2732, height: 2732, channels: 3, background: navy } })
    .composite([{ input: mark, gravity: 'centre' }])
    .png()
    .toFile(`ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732${n}.png`)
}
console.log('Icons written')
