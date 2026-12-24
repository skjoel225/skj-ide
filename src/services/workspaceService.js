const WORKSPACES_KEY = 'skj.workspaces'

export function getWorkspaces() {
  try {
    const raw = JSON.parse(localStorage.getItem(WORKSPACES_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((w) => w && w.id && w.name) : []
  } catch {
    return []
  }
}

export function saveWorkspace({ name, folders = [], layout = {} }) {
  const cleanName = String(name || '').trim()
  if (!cleanName) return null
  const list = getWorkspaces()
  const existingIndex = list.findIndex(
    (w) => String(w.name).toLowerCase() === cleanName.toLowerCase()
  )
  const workspace = {
    id: existingIndex >= 0 ? list[existingIndex].id : `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    folders: folders.filter(Boolean),
    layout,
    savedAt: Date.now(),
  }
  if (existingIndex >= 0) list[existingIndex] = workspace
  else list.unshift(workspace)
  try {
    localStorage.setItem(WORKSPACES_KEY, JSON.stringify(list.slice(0, 30)))
  } catch {
    // Ignore storage errors.
  }
  return workspace
}

export function deleteWorkspace(id) {
  const list = getWorkspaces().filter((w) => w.id !== id)
  try {
    localStorage.setItem(WORKSPACES_KEY, JSON.stringify(list))
  } catch {
    // Ignore.
  }
  return list
}

export default { getWorkspaces, saveWorkspace, deleteWorkspace }
