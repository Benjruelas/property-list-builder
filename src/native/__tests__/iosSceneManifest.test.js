import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const plist = readFileSync('ios/App/App/Info.plist', 'utf8')
const appDelegate = readFileSync('ios/App/App/AppDelegate.swift', 'utf8')

describe('iOS 27 scene lifecycle', () => {
  it('declares a single scene that loads Main.storyboard', () => {
    expect(plist).toContain('<key>UIApplicationSceneManifest</key>')
    expect(plist).toContain('<key>UISceneStoryboardFile</key>')
    expect(plist).toContain('<string>Main</string>')
    expect(plist).toContain('$(PRODUCT_MODULE_NAME).SceneDelegate')
    expect(plist).toContain('<key>UIApplicationSupportsMultipleScenes</key>')
  })

  it('forwards opened URLs to Google Sign-In and Capacitor from the scene delegate', () => {
    expect(appDelegate).toContain('class SceneDelegate')
    expect(appDelegate).toContain('GIDSignIn.sharedInstance.handle(url)')
    expect(appDelegate).toContain('func scene(_ scene: UIScene, openURLContexts')
    expect(appDelegate).toContain('func scene(_ scene: UIScene, continue userActivity')
  })
})
