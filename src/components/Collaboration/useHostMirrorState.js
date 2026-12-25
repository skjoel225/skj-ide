import { useEffect, useState } from 'react'
import { collaborationService } from '../../services/collaborationService'

/**
 * État de la session miroir de l'hôte (nom du projet, terminaux ouverts,
 * terminal actif), reçu en direct par les invités.
 */
export function useHostMirrorState() {
  const [state, setState] = useState(() => collaborationService.getHostMirrorState())

  useEffect(() => {
    const refresh = () => setState(collaborationService.getHostMirrorState())
    const unsubMirror = collaborationService.onChange('mirror-state', (next) => setState(next || collaborationService.getHostMirrorState()))
    const unsubRoom = collaborationService.onChange('room', refresh)
    refresh()
    return () => {
      unsubMirror()
      unsubRoom()
    }
  }, [])

  return state
}
