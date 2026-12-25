import { meldeGeraeteEinstellung } from '@/lib/geraete-schalter'

/** Wählbare Startseiten (#525). Feste Ziele – aus dem Speicher kommt nie ein Pfad. */
export const STARTSEITEN = {
  heute: '/',
  urlaube: '/urlaube',
  packliste: '/packliste',
} as const

export type Startseite = keyof typeof STARTSEITEN

const KEY = 'campcheck.startseite'
/** Gesetzt, sobald die App in diesem Tab läuft: danach führt `/` immer zu „Heute“ */
const GESTARTET_KEY = 'campcheck.gestartet'

/** Gilt für dieses Gerät. Standard: Heute. */
export function leseStartseite(): Startseite {
  try {
    const wert = localStorage.getItem(KEY)
    if (wert && Object.hasOwn(STARTSEITEN, wert)) return wert as Startseite
  } catch {
    // Server oder gesperrter Speicher
  }
  return 'heute'
}

export function schreibeStartseite(startseite: Startseite): void {
  try {
    localStorage.setItem(KEY, startseite)
  } catch {
    // ignore
  }
  meldeGeraeteEinstellung()
  void fuerOfflineVormerken(STARTSEITEN[startseite])
}

/**
 * Der Service Worker kennt eine Seite offline nur, wenn sie schon einmal direkt geladen wurde (nicht
 * über das Menü). Ohne diesen Abruf stünde beim nächsten Start ohne Netz die Offline-Seite da.
 */
async function fuerOfflineVormerken(pfad: string): Promise<void> {
  try {
    const antwort = await fetch(pfad)
    // Abgelaufene Anmeldung: nicht die Login-Seite ablegen
    if (!antwort.ok || antwort.redirected) return
    // Cache der HTML-Seiten aus src/app/sw.ts
    await (await caches.open('app-html')).put(pfad, antwort)
  } catch {
    // offline oder ohne Cache Storage
  }
}

/** Ziel nach der Anmeldung: Startseite, außer es wurde eine bestimmte Seite aufgerufen. */
export function zielNachAnmeldung(callbackUrl: string): string {
  return callbackUrl === '/' ? STARTSEITEN[leseStartseite()] : callbackUrl
}

/**
 * Läuft im <head>, bevor „Heute“ gezeichnet wird. Leitet nur beim App-Start weiter: `/` ohne
 * Parameter, noch nichts in diesem Tab geöffnet und nicht aus der App heraus (neuer Tab).
 * `replace`, damit „Zurück“ nicht wieder bei `/` landet. Als Text statt per `toString()`, siehe #274.
 */
export const STARTSEITE_SKRIPT = `(function(){try{
var l=location,s=sessionStorage,g=s.getItem(${JSON.stringify(GESTARTET_KEY)});
s.setItem(${JSON.stringify(GESTARTET_KEY)},'1');
if(g||l.pathname!=='/'||l.search||document.referrer.indexOf(l.origin+'/')===0)return;
var z=${JSON.stringify({ urlaube: STARTSEITEN.urlaube, packliste: STARTSEITEN.packliste })},w=localStorage.getItem(${JSON.stringify(KEY)});
if(w!=='urlaube'&&w!=='packliste')return;
document.documentElement.style.visibility='hidden';
l.replace(z[w]);
}catch(e){}})()`
