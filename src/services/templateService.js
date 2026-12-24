import { fileService } from './fileService'

export const TEMPLATES = [
  {
    id: 'web',
    name: 'Page web (HTML / CSS / JS)',
    description: 'index.html, style.css, script.js',
    mainFile: 'index.html',
  },
  {
    id: 'node',
    name: 'Script Node.js',
    description: 'index.js, package.json',
    mainFile: 'index.js',
  },
  {
    id: 'python',
    name: 'Script Python',
    description: 'main.py',
    mainFile: 'main.py',
  },
]

const TEMPLATE_FILES = {
  web: {
    'index.html': `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Mon projet</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <main class="page">
      <h1>Bonjour depuis SKJ IDE</h1>
      <p id="message">Votre page est prête.</p>
      <button id="action" type="button">Cliquer ici</button>
    </main>
    <script src="script.js"></script>
  </body>
</html>
`,
    'style.css': `:root {
  color-scheme: dark;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #13161d;
  color: #dfe4ec;
}

.page {
  max-width: 520px;
  padding: 32px;
  text-align: center;
}

button {
  margin-top: 12px;
  padding: 8px 16px;
  border: 0;
  border-radius: 6px;
  background: #4d8df0;
  color: #fff;
  font-size: 14px;
  cursor: pointer;
}
`,
    'script.js': `const button = document.getElementById('action')
const message = document.getElementById('message')

button?.addEventListener('click', () => {
  if (message) message.textContent = 'Bouton cliqué !'
})
`,
  },
  node: {
    'index.js': `function main() {
  console.log('Bonjour depuis Node.js')
}

main()
`,
    'package.json': `{
  "name": "mon-projet",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "start": "node index.js"
  }
}
`,
  },
  python: {
    'main.py': `def main():
    print("Bonjour depuis Python")


if __name__ == "__main__":
    main()
`,
  },
}

/**
 * Crée les fichiers d'un modèle dans le dossier du projet sans jamais
 * écraser un fichier existant.
 */
export async function applyTemplate(templateId, projectRoot) {
  if (!projectRoot) {
    return { ok: false, error: "Ouvrez d'abord un dossier de projet." }
  }
  const files = TEMPLATE_FILES[templateId]
  const template = TEMPLATES.find((t) => t.id === templateId)
  if (!files || !template) {
    return { ok: false, error: 'Modèle inconnu.' }
  }
  const root = String(projectRoot).replace(/[\\/]+$/, '')
  const created = []
  const skipped = []
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = `${root}/${relPath}`
    try {
      const exists = await fileService.exists(fullPath)
      if (exists) {
        skipped.push(relPath)
        continue
      }
      await fileService.writeFile(fullPath, content)
      created.push(relPath)
    } catch (err) {
      return { ok: false, error: `Impossible de créer ${relPath} : ${err.message || err}` }
    }
  }
  return {
    ok: true,
    created,
    skipped,
    mainFile: `${root}/${template.mainFile}`,
    templateName: template.name,
  }
}

export default { TEMPLATES, applyTemplate }
