import { useEffect, useRef, useState } from 'react'
import { AVAILABLE_TRACKS } from '../utils/trackLoader'
import type { TrackMeta } from '../types/curriculum'

const storageKey = 'activeTrackId'
const defaultTrack = AVAILABLE_TRACKS[0]!

function findTrack(id: string | null): TrackMeta | undefined {
  return AVAILABLE_TRACKS.find((track) => track.id === id)
}

export default function TrackSelector({
  onTrackChange,
}: {
  onTrackChange: (track: TrackMeta) => void
}) {
  const [selectedTrack, setSelectedTrack] = useState(defaultTrack)
  const [storageError, setStorageError] = useState('')
  const initialized = useRef(false)

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true

    let initialTrack = defaultTrack
    try {
      initialTrack = findTrack(localStorage.getItem(storageKey)) ?? defaultTrack
      localStorage.setItem(storageKey, initialTrack.id)
    } catch {
      setStorageError('Could not access saved track preferences.')
    }
    setSelectedTrack(initialTrack)
    onTrackChange(initialTrack)
  }, [onTrackChange])

  function handleChange(trackId: string) {
    const nextTrack = findTrack(trackId)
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
        value={selectedTrack.id}
        onChange={(event) => handleChange(event.target.value)}
        aria-label="Select learning track"
      >
        {AVAILABLE_TRACKS.map((track) => (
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
