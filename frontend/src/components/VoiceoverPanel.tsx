import { useEffect, useState } from 'react';
import { getVoices, generateVoiceover, type Voice } from '../api/client';
import type { MediaAsset } from '../types';

interface VoiceoverPanelProps {
  projectId: string;
  /** Called with the generated audio asset so the editor can add it to the timeline. */
  onGenerated: (asset: MediaAsset) => void;
}

const PREFERRED = ['Samantha', 'Alex', 'Daniel', 'Karen', 'Aman'];

export default function VoiceoverPanel({ projectId, onGenerated }: VoiceoverPanelProps) {
  const [text, setText] = useState('');
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voice, setVoice] = useState('');
  const [available, setAvailable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastDuration, setLastDuration] = useState<number | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    getVoices(ctrl.signal)
      .then((r) => {
        setAvailable(r.available);
        setVoices(r.voices);
        const en = r.voices.filter((v) => v.lang.startsWith('en'));
        const pick =
          PREFERRED.map((n) => en.find((v) => v.name === n)).find(Boolean) ||
          en[0] ||
          r.voices[0];
        if (pick) setVoice(pick.name);
      })
      .catch(() => setAvailable(false));
    return () => ctrl.abort();
  }, []);

  const enVoices = voices.filter((v) => v.lang.startsWith('en'));
  const shown = enVoices.length ? enVoices : voices;

  async function handleGenerate() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const asset = await generateVoiceover(projectId, text.trim(), voice || undefined);
      setLastDuration(asset.durationSec);
      onGenerated(asset);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to generate voiceover');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={styles.panel}>
      <div style={styles.head}>
        <h3 style={styles.title}>Voiceover</h3>
      </div>

      {!available ? (
        <p className="muted" style={styles.hint}>
          Text-to-speech isn't available on this server.
        </p>
      ) : (
        <>
          <p className="muted" style={styles.hint}>
            Type a script and generate a spoken voiceover — it's added to the audio track.
          </p>

          <textarea
            className="input"
            style={styles.textarea}
            rows={6}
            placeholder="Type what the voiceover should say…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />

          <div className="field">
            <label>Voice</label>
            <select
              className="select"
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
            >
              {shown.map((v) => (
                <option key={v.id} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>

          {error && <div style={styles.error}>{error}</div>}
          {lastDuration != null && !error && (
            <p className="dim" style={{ fontSize: 12 }}>
              ✓ Added a {lastDuration.toFixed(1)}s voiceover to the audio track.
            </p>
          )}

          <button
            type="button"
            className="btn btn-primary"
            style={styles.btn}
            disabled={busy || !text.trim()}
            onClick={handleGenerate}
          >
            {busy ? 'Generating…' : '🎙 Generate voiceover'}
          </button>
        </>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    width: 268,
    flexShrink: 0,
    background: 'var(--panel)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    padding: 14,
    gap: 12,
    overflowY: 'auto',
  },
  head: { display: 'flex', alignItems: 'center' },
  title: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  hint: { fontSize: 12, lineHeight: 1.5, margin: 0 },
  textarea: { resize: 'vertical', minHeight: 96, lineHeight: 1.5 },
  btn: { width: '100%' },
  error: {
    padding: '8px 10px',
    borderRadius: 6,
    background: 'rgba(255,92,122,0.12)',
    color: 'var(--danger)',
    fontSize: 12,
  },
};
