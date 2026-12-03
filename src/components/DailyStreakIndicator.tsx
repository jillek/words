import type { StreakStats } from '../utils/streak'

export default function DailyStreakIndicator({ stats }: { stats: StreakStats }) {
  const radius = 15
  const circumference = 2 * Math.PI * radius
  const progress = Math.min(stats.wordsPracticedToday, stats.dailyTarget) / stats.dailyTarget

  return (
    <div
      className="daily-streak-indicator"
      aria-label={`${stats.currentStreak} day streak. ${stats.wordsPracticedToday} of ${stats.dailyTarget} words practiced today.`}
    >
      <span className="streak-flame" aria-hidden="true">🔥</span>
      <span className="streak-count">
        <strong>{stats.currentStreak}</strong>
        <small>day streak</small>
      </span>
      <svg className="daily-progress-ring" viewBox="0 0 40 40" aria-hidden="true">
        <circle className="progress-ring-track" cx="20" cy="20" r={radius} />
        <circle
          className="progress-ring-value"
          cx="20"
          cy="20"
          r={radius}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - progress)}
          transform="rotate(-90 20 20)"
        />
        <text x="20" y="22.5">{stats.wordsPracticedToday}/{stats.dailyTarget}</text>
      </svg>
    </div>
  )
}
