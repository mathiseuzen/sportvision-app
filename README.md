# SportVision

Web app responsive (téléphone + PC) qui analyse en temps réel la posture via la caméra pour valider la forme des exercices (pompes, squats).

## Stack
Vite + TypeScript, MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`), site statique hébergé sur Vercel.

## Scripts
- `npm install`
- `npm run dev` : serveur de développement
- `npm run build` : build de production (sortie `dist/`)
- `npm run preview` : prévisualise le build

## Confidentialité
Toute l'analyse tourne dans le navigateur. Aucune vidéo n'est envoyée à un serveur.
