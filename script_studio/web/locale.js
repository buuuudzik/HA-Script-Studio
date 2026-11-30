import {messages} from './translations.js'

export const languages = {en: 'English', pl: 'Polski', de: 'Deutsch', es: 'Español'}
const preferenceKey = 'script-studio:language'

export function resolveLanguage(preference, homeAssistantLanguage) {
  if (Object.hasOwn(languages, preference)) return preference
  const primary = typeof homeAssistantLanguage === 'string' ? homeAssistantLanguage.toLowerCase().split(/[-_]/)[0] : ''
  return Object.hasOwn(languages, primary) ? primary : 'en'
}

function homeAssistantLanguage() {
  try {
    if (window.parent === window) return
    const parent = window.parent.document
    return parent.querySelector('home-assistant')?.hass?.locale?.language || parent.documentElement.lang
  } catch {
    // Ingress is normally same-origin. Direct and cross-origin views use English.
  }
}

export let languagePreference = 'auto'
try {
  const saved = localStorage.getItem(preferenceKey)
  if (Object.hasOwn(languages, saved)) languagePreference = saved
} catch {
  // Browsers can restrict storage in embedded pages.
}

export let language = resolveLanguage(languagePreference, homeAssistantLanguage())

export function setLanguagePreference(preference) {
  languagePreference = Object.hasOwn(languages, preference) ? preference : 'auto'
  try {
    if (languagePreference === 'auto') localStorage.removeItem(preferenceKey)
    else localStorage.setItem(preferenceKey, languagePreference)
  } catch {
    // The selected language still applies to the current page.
  }
  language = resolveLanguage(languagePreference, homeAssistantLanguage())
}

export function t(source) {
  const translation = Object.hasOwn(messages, source) ? messages[source] : undefined
  if (language === 'pl') return translation?.pl ?? source
  return translation?.[language] ?? translation?.en ?? source
}
