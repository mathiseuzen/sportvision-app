# SportVision

Web app responsive (téléphone + PC) qui analyse en temps réel la posture via la caméra pour valider la forme des exercices (pompes, squats). Vision par ordinateur 100 % côté navigateur : aucune vidéo n'est envoyée à un serveur.

## Stack (par défaut, sauf décision contraire de l'orchestrateur)
- Vite + TypeScript, site statique (pas de backend)
- MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`), WebGL/GPU, tourne dans le navigateur
- `getUserMedia` (HTTPS obligatoire : Vercel le fournit)
- Hébergement Vercel, code sur GitHub

## Design
Thème sombre noir / gris anthracite, accent unique. Mobile-first, fluide (60 fps visé, canvas overlay sur la vidéo).

## Équipe d'agents (`.claude/agents/`)
- `orchestrator` : planifie, répond aux questions des autres, arbitre, réoriente
- `ui-ux` : interface, responsive, design system
- `vision` : détection de pose, angles, comptage de reps, règles de forme
- `devops` : repo GitHub, README, commits/push, déploiement Vercel

## Règles communes
- Avancer étape par étape : un agent = une tâche cadrée à la fois.
- Un agent bloqué ou en désaccord pose sa question à l'orchestrateur au lieu de décider seul hors de son périmètre.
- Contrat entre `vision` et `ui-ux` : `vision` expose un module qui émet `{ landmarks, angles, reps, feedback[] }` à chaque frame ; `ui-ux` ne fait que l'afficher.
- Ne jamais committer de secrets. Ne pas push/déployer sans demande explicite de l'utilisateur.
