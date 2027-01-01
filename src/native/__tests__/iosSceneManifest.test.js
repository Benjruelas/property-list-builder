import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const plist = readFileSync('ios/App/App/Info.plist', 'utf8')
const appDelegate = readFileSync('ios/App/App/AppDelegate.swift', 'utf8')
const sceneDelegate = readFileSync('ios/App/App/SceneDelegate.swift', 'utf8')

describe('iOS 27 scene lifecycle', () => {
  it('declares a single UIScene with Default Configuration', () => {
    expect(plist).toContain('<key>UIApplicationSceneManifest</key>')
    expect(plist).toContain('<string>Default Configuration</string>')
    expect(plist).toContain('$(PRODUCT_MODULE_NAME).SceneDelegate')
    expect(plist).toContain('<key>UIApplicationSupportsMultipleScenes</key>')
  })

  it('wires SceneDelegate from the application delegate', () => {
    expect(appDelegate).toContain('configurationForConnecting')
    expect(appDelegate).toContain('Default Configuration')
    expect(appDelegate).toContain('SceneDelegate.self')
  })

  it('forwards opened URLs to Google Sign-In and Capacitor from the scene delegate', () => {
    expect(sceneDelegate).toContain('class SceneDelegate')
    expect(sceneDelegate).toContain('GIDSignIn.sharedInstance.handle(url)')
    expect(sceneDelegate).toContain('func scene(_ scene: UIScene, openURLContexts')
    expect(sceneDelegate).toContain('func scene(_ scene: UIScene, continue userActivity')
  })
})
