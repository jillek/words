import { useEffect, useState } from 'react'
import { AVAILABLE_TRACKS, loadAvailableTracks } from '../utils/trackLoader'
import type { TrackMeta } from '../types/curriculum'

const storageKey = 'activeTrackId'

export default function TrackSelector({
  onTrackChange,
}: {
  onTrackChange: (track: TrackMeta) => void
}) {
  const [tracks, setTracks] = useState<TrackMeta[]>([])
  const [selectedTrack, setSelectedTrack] = useState<TrackMeta | null>(null)
  const [storageError, setStorageError] = useState('')

  useEffect(() => {
    let active = true
    loadAvailableTracks()
      .catch((error: unknown) => {
        if (active) {
          setStorageError(
            error instanceof Error
              ? `Could not load track manifest. Showing built-in tracks. ${error.message}`
              : 'Could not load track manifest. Showing built-in tracks.',
          )
        }
        return AVAILABLE_TRACKS
      })
      .then((availableTracks) => {
        if (!active) return
        setTracks(availableTracks)
        let initialTrack = availableTracks[0]!
        try {
          const savedTrackId = localStorage.getItem(storageKey)
          initialTrack = availableTracks.find((track) => track.id === savedTrackId) ?? initialTrack
          localStorage.setItem(storageKey, initialTrack.id)
        } catch {
          setStorageError('Could not access saved track preferences.')
        }
        setSelectedTrack(initialTrack)
        onTrackChange(initialTrack)
      })
    return () => {
      active = false
    }
  }, [onTrackChange])

  function handleChange(trackId: string) {
    const nextTrack = tracks.find((track) => track.id === trackId)
    if (!nextTrack) return

    setSelectedTrack(nextTrack)
    setStorageError('')
    try {
      localStorage.setItem(storageKey, nextTrack.id)
    } catch {
      setStorageError('Track changed, but could not save your preference.')
    }
    onTrackChange(nextTrack)
  }

  return (
    <label className="track-selector">
      <span className="track-selector-label">LEARNING TRACK</span>
      <select
        value={selectedTrack?.id ?? ''}
        onChange={(event) => handleChange(event.target.value)}
        aria-label="Select learning track"
        disabled={!selectedTrack}
      >
        {!selectedTrack && <option value="">Loading tracks…</option>}
        {tracks.map((track) => (
          <option key={track.id} value={track.id}>
            {track.title}
          </option>
        ))}
      </select>
      {storageError && (
        <span className="track-selector-error" role="alert">
          {storageError}
        </span>
      )}
    </label>
  )
}
