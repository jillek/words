import { useEffect } from 'react'
import confetti from 'canvas-confetti'
import { X } from 'lucide-react'
import type { StreakStats } from '../utils/streak'

type DailyRewardModalProps = {
  open: boolean
  category: 'toddler' | 'adult'
  stats: StreakStats
  onClose: () => void
}

export default function DailyRewardModal({ open, category, stats, onClose }: DailyRewardModalProps) {
  useEffect(() => {
    if (!open) return
    confetti({ particleCount: 90, spread: 72, origin: { y: 0.65 }, disableForReducedMotion: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, open])

  if (!open) return null

  return (
    <div className="modal-backdrop daily-reward-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="daily-reward-modal" role="dialog" aria-modal="true" aria-labelledby="daily-reward-title">
        <button className="icon-button daily-reward-close" aria-label="Close daily reward" onClick={onClose}><X size={18} /></button>
        {category === 'toddler' ? (
          <div className="reward-stamp" aria-hidden="true">⭐</div>
        ) : (
          <div className="reward-flame" aria-hidden="true">🔥</div>
        )}
        <span className="section-kicker">DAILY GOAL COMPLETE</span>
        <h2 id="daily-reward-title">{category === 'toddler' ? 'Amazing work!' : 'Practice goal reached!'}</h2>
        <p className="daily-reward-description">
          {category === 'toddler'
            ? `You practiced ${stats.dailyTarget} words today. Keep your learning flame glowing!`
            : `You practiced ${stats.dailyTarget} words today. Great consistency keeps learning moving.`}
        </p>
        {category === 'toddler' ? (
          <div className="reward-toddler-badge"><span>🌟</span> Super learner <span>🌟</span></div>
        ) : (
          <div className="reward-stats">
            <div><strong>+{stats.dailyTarget * 10} XP</strong><span>earned today</span></div>
            <div><strong>🔥 {stats.currentStreak}</strong><span>day streak</span></div>
            <div>
              <strong>{stats.accuracyAverageToday === null ? '—' : `${Math.round(stats.accuracyAverageToday)}%`}</strong>
              <span>daily pronunciation average</span>
            </div>
          </div>
        )}
        <button className="primary-button daily-reward-button" onClick={onClose}>Keep learning</button>
      </section>
    </div>
  )
}
