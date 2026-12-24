import type { ManifestEntry } from '../data/types.ts';
import { type Translate, useLang } from '../i18n/index.ts';
import { LIVE_ID } from '../state/data.ts';
import { encodeShare } from '../state/share.ts';
import { useStore } from '../state/store.ts';
import { IconButton } from './common.tsx';
import { Icon } from './icons.tsx';

const label = (v: ManifestEntry, latest: string | undefined, t: Translate): string => {
  if (v.channel === 'pbe') return `${v.patch} · ${t('pbe')}`;
  if (v.id === LIVE_ID) return `${v.patch} · ${t('fetchedLive')}`;
  return v.id === latest ? `${v.id} · ${t('live')}` : v.id;
};

const facts = (v: ManifestEntry, t: Translate): string =>
  [`Build ${v.build}`, v.exportedAt.slice(0, 10), v.hotfixes ? t('hotfixes', { n: v.hotfixes }) : '']
    .filter(Boolean)
    .join(' · ');

/** Puts a link to the current boards, or to the fight being watched, on the clipboard. */
async function share(): Promise<void> {
  const { mode, watched, scenario, entry, notify } = useStore.getState();
  const shown = mode === 'replay' ? watched : null;
  const code = await encodeShare({
    ...(entry ? { data: entry.hash } : {}),
    ...(shown ? { seed: shown.seed } : {}),
    scenario: shown?.scenario ?? scenario,
  });
  const url = `${location.origin}${location.pathname}${location.search}#s=${code}`;
  try {
    await navigator.clipboard.writeText(url);
    notify('linkCopied');
  } catch {
    history.replaceState(null, '', url);
    notify('copyFailed', undefined, true);
  }
}

export function Header() {
  const { t, lang } = useLang();
  const { manifest, entry, openVersion, updating, checkUpdates, setDialog, setLang } = useStore();
  return (
    <header className="app-header">
      <h1>
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M16 1.500 28.600 8.800v14.400L16 30.500 3.400 23.200V8.800z" fill="var(--gold)" />
          <path d="m9.500 9 13 13.500M22.500 9l-13 13.500" stroke="var(--bg)" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <span>{t('title')}</span>
      </h1>
      <div className="patch">
        <select
          aria-label={t('patch')}
          title={entry ? facts(entry, t) : undefined}
          value={entry?.id ?? ''}
          onChange={(e) => void openVersion(e.target.value)}
        >
          {manifest?.versions.map((v) => (
            <option key={v.id} value={v.id}>
              {t('patch')} {label(v, manifest.latest, t)}
            </option>
          ))}
        </select>
        <IconButton
          icon="refresh"
          className={updating ? 'spinning' : ''}
          label={updating ? t('checking') : t('checkUpdates')}
          disabled={updating}
          onClick={() => void checkUpdates()}
        />
      </div>
      <nav>
        <button type="button" className="button" onClick={() => setDialog('boards')}>
          <Icon name="folder" />
          <span>{t('boards')}</span>
        </button>
        <button type="button" className="button" onClick={() => void share()}>
          <Icon name="share" />
          <span>{t('share')}</span>
        </button>
        <button type="button" className="button" onClick={() => setDialog('about')}>
          <Icon name="help" />
          <span>{t('about')}</span>
        </button>
        <button
          type="button"
          className="button language"
          lang={lang === 'zh' ? 'en' : 'zh-Hant'}
          title={t('languageHint')}
          onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
        >
          {t('language')}
        </button>
      </nav>
    </header>
  );
}
