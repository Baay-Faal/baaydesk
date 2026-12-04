<p align="center">
  <img src="./assets/logo.svg" width="72" height="72" alt="Logo Baay_Desk" />
</p>

<h1 align="center">Baay_Desk</h1>

<p align="center">
  <strong>Bureau virtuel Pixel Art (vue de dessus) pour Google Antigravity &amp; Antigravity IDE.</strong><br/>
  Observez vos agents Gemini et sous-agents coder, lancer des commandes, consulter la doc, boire un café et lire le journal en temps réel — sans rien modifier dans vos projets.
</p>

<p align="center">
  <a href="./README.md">🇬🇧 English version</a> ·
  <a href="#installation-sur-une-autre-machine">Installation</a> ·
  <a href="#à-quoi-ça-sert-pour-un-développeur-antigravity">Utilité</a>
</p>

<p align="center">
  <img src="./assets/baay-desk-demo.gif" alt="Démo de Baay_Desk — bureau virtuel pixel art vue de dessus" width="760" />
</p>

---

## À quoi ça sert pour un développeur Antigravity ?

Lorsque vous travaillez avec plusieurs conversations, tâches en arrière-plan ou sous-agents sur **Antigravity** / **Antigravity IDE**, **Baay_Desk** vous offre un tableau de bord visuel léger et non intrusif :

- **Visibilité instantanée :** Chaque session active et chaque sous-agent (`invoke_subagent`) est représenté par un personnage dans un bureau 2D vue de dessus avec un badge d'action (`[CODE]`, `[>_]`, `[DOC]`, `[TEAM]`, `[CAFE]`, `[NEWS]`).
- **Zéro pollution de vos projets :** Tout est installé globalement dans `~/.gemini/config/plugins/baay-desk/` et l'état vit uniquement dans `${PLUGIN_DATA}/state.json`. Aucun fichier n'est ajouté dans vos dépôts Git.
- **Aucune gêne sur l'IDE ni les permissions :** Hooks strictement passifs (`SessionStart`, `PreInvocation`, `PostToolUse`, `Stop` — **aucun `PreToolUse`**), tolérance aux pannes silencieuse (`fail-open`) et timeout court (`3s`).
- **Respect de la confidentialité :** Aucun contenu de fichier, prompt complet, secret ou commande shell brute n'est enregistré.
- **Bouton `ON` / `OFF` intégré :** Mettez en pause ou reprenez le suivi en un clic directement depuis la barre de Baay_Desk.
- **Compatible Antigravity & Antigravity IDE :** Fonctionne en tant que **MCP App** intégrée (`aux_pane` / `global`) et en **aperçu web local** (`http://127.0.0.1:4242`) pour le *Simple Browser* d'Antigravity IDE.

---

## Comportements dans le bureau

| État de l'agent | Événement Antigravity | Animation dans Baay_Desk |
| :--- | :--- | :--- |
| **Arrivée** | `SessionStart` | Le personnage arrive et rejoint un bureau libre |
| **Réflexion** | `PreInvocation` | Assis à son poste avec bulle `[...]` |
| **Code** | `PostToolUse` (`edit_file`, `write_file`) | Tape au clavier devant un écran bleu |
| **Terminal / Tests** | `PostToolUse` (`run_command`, `manage_task`) | Écran vert terminal (`[>_]`) |
| **Lecture / Doc** | `PostToolUse` (`read_file`, `search_web`) | Se déplace vers la bibliothèque (`[DOC]`) |
| **Sous-agent** | `PostToolUse` (`invoke_subagent`) | Un collègue rejoint un autre bureau |
| **Pause** | `Stop` ou inactivité > 15 s | Va boire un **café** (tasse fumante) ou s'assoit sur le **canapé lire le journal** |

---

## Installation sur une autre machine

### Prérequis
- **Node.js `>= 20`** installé sur la machine (`node -v`).
- **Google Antigravity** et/ou **Antigravity IDE**.
- *(Aucun `npm install` requis pour l'utilisateur final : l'interface compilée `dist/index.html` est déjà incluse.)*

### Méthode 1 : Via la CLI Antigravity
```bash
agy plugin install https://github.com/Baay-Faal/baaydesk
```

### Méthode 2 : Installation universelle (Windows / macOS / Linux)
```bash
git clone https://github.com/Baay-Faal/baaydesk.git
cd baaydesk
node scripts/install.mjs
```

Le script installe automatiquement le plugin dans `~/.gemini/config/plugins/baay-desk/`.
Redémarrez ensuite Antigravity / Antigravity IDE (ou rechargez les serveurs MCP).

### Vérifier l'installation
```bash
npm test
```

### Désinstaller
```bash
node scripts/install.mjs --uninstall
```

---

## Utilisation

- **Dans Antigravity :** Demandez dans le chat *« Ouvre Baay_Desk »* (ou ouvrez-le depuis le menu `+` du panneau latéral).
- **Dans Antigravity IDE :** Demandez *« Lance l'aperçu web de Baay_Desk »* pour obtenir l'URL `http://127.0.0.1:4242` et l'ouvrir dans **Simple Browser** à côté de votre code.
- **Boutons de la barre :**
  - **`ON` / `OFF`** : Active ou met en pause le suivi des hooks en temps réel.
  - **`Démo`** : Simule des agents qui codent, prennent un café et lisent le journal même sans tâche en cours.
  - **`Journal`** : Affiche ou masque l'historique des 50 derniers événements.

---

## Perspectives (Roadmap)

- **Support de Cursor :** Connecter les hooks de Cursor vers `scripts/state.mjs` pour animer les sessions Cursor dans le même bureau.
- **Support de VS Code :** Ajouter une extension/webview légère ou un adaptateur de hooks compatible VS Code.
- **Personnalisation du bureau :** Thèmes (mode nuit, loft studio), avatars personnalisables et notifications sonores optionnelles.

## Licence

MIT — voir [LICENSE](./LICENSE).
