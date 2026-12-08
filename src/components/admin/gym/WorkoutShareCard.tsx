import { useEffect, useState } from 'react';
import { Download, Share } from 'lucide-react';
import type { GymLibrary, GymWorkout } from '../../../lib/gym';
import GymScreen from './GymScreen';
import type { useGymRequest } from './useGymJournal';
import { gymCardFormats, gymDayCardText, renderGymDayCard, summarizeGymDay, type GymCardFormat } from './workoutShare';

type Card = Awaited<ReturnType<typeof renderGymDayCard>> & { url: string; canShare: boolean };

type Preview =
  | { status: 'loading' | 'empty' | 'error' }
  | { status: 'ready'; cards: Record<GymCardFormat, Card>; description: string; hasVolume: boolean };

export default function WorkoutShareCard({ date, pendingWorkouts, request, back }: {
  date: string;
  pendingWorkouts: GymWorkout[];
  request: ReturnType<typeof useGymRequest>;
  back: () => void;
}) {
  const [preview, setPreview] = useState<Preview>({ status: 'loading' });
  const [format, setFormat] = useState<GymCardFormat>('portrait');
  const [attempt, setAttempt] = useState(0);
  const [shareError, setShareError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];
    setPreview({ status: 'loading' });

    const generate = async () => {
      try {
        const saved: GymWorkout[] = [];
        let offset: number | null = 0;
        while (offset !== null) {
          const page: Pick<GymLibrary, 'workouts' | 'nextOffset'> = await request(`?date=${encodeURIComponent(date)}&offset=${offset}`);
          if (cancelled) return;
          saved.push(...page.workouts);
          offset = page.nextOffset;
        }

        const day = summarizeGymDay(date, saved, pendingWorkouts);
        if (!day.totalSets) {
          setPreview({ status: 'empty' });
          return;
        }

        const [portrait, landscape] = await Promise.all([
          renderGymDayCard(day, 'portrait'), renderGymDayCard(day, 'landscape'),
        ]);
        if (cancelled) return;
        const previewCard = (image: typeof portrait): Card => {
          const url = URL.createObjectURL(image.file);
          objectUrls.push(url);
          return {
            ...image,
            url,
            canShare: typeof navigator.share === 'function' && navigator.canShare?.({ files: [image.file] }) === true,
          };
        };
        const text = gymDayCardText(day);
        const exercises = text.exercises.map(exercise => `${exercise.name}, ${exercise.details}`).join('. ');
        setPreview({
          status: 'ready',
          cards: { portrait: previewCard(portrait), landscape: previewCard(landscape) },
          description: `Workout log for ${text.date}. ${text.label} ${text.headline}. ${text.details}. ${exercises}.`,
          hasVolume: day.volumeKg > 0,
        });
      } catch {
        if (!cancelled) setPreview({ status: 'error' });
      }
    };

    void generate();
    return () => {
      cancelled = true;
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
  }, [attempt, date, pendingWorkouts, request]);

  const share = async (file: File) => {
    setShareError('');
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setShareError('Sharing couldn’t open. You can download the image instead.');
      }
    }
  };

  const card = preview.status === 'ready' ? preview.cards[format] : undefined;

  return (
    <GymScreen title="Share workout" back={back} backLabel="Back to Gym">
      <div className="gym-share-card">
        {preview.status === 'loading' && <p role="status">Preparing your card…</p>}
        {preview.status === 'empty' && <p className="gym-empty">There are no completed sets for this day.</p>}
        {preview.status === 'error' && (
          <div className="gym-notice">
            <p role="alert">Couldn’t prepare the full day’s card. Check your connection and try again.</p>
            <div className="gym-actions">
              <button type="button" className="gym-button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
            </div>
          </div>
        )}
        {preview.status === 'ready' && card && (
          <>
            <div className="gym-share-formats" role="group" aria-label="Card orientation">
              {gymCardFormats.map(option => (
                <button type="button" className="gym-button" key={option} aria-pressed={format === option}
                  onClick={() => { setShareError(''); setFormat(option); }}>
                  {option === 'portrait' ? 'Portrait' : 'Landscape'}
                </button>
              ))}
            </div>
            <img className={`gym-share-preview gym-share-preview--${format}`} src={card.url}
              width={card.width} height={card.height} alt={preview.description} />
            <div className="gym-share-actions">
              {card.canShare && (
                <button type="button" className="gym-button gym-primary" onClick={() => void share(card.file)}>
                  <Share size={18} aria-hidden="true" /> Share image
                </button>
              )}
              <a className={`gym-button ${card.canShare ? 'gym-outline' : 'gym-primary'}`}
                href={card.url} download={card.file.name}>
                <Download size={18} aria-hidden="true" /> Download PNG
              </a>
            </div>
            {shareError && <p role="alert" className="gym-error">{shareError}</p>}
            {preview.hasVolume && (
              <p className="gym-share-note">Volume is logged weight × reps, including drops.
                Per-hand weights count both hands. Bodyweight and assistance don’t add to volume.</p>
            )}
          </>
        )}
      </div>
    </GymScreen>
  );
}
