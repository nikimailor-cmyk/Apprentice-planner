// Список общедоступных ярлыков профилей. Не храните здесь PIN-коды и пароли.
// Первый email сохранён из v2.1, чтобы существующий пользователь сохранил UID.
const LOGIN_PROFILES = [
  { id: 'student', label: 'Ученик(Дмитрий Романович)', avatar: '🎓', email: 'lifebalance@apprentice-planner.firebaseapp.com' },
  { id: 'p2', label: 'Ученик 2', avatar: '🌿', email: 'lifebalance-2@apprentice-planner.firebaseapp.com' },
  { id: 'p3', label: 'Ученик 3', avatar: '🎵', email: 'lifebalance-3@apprentice-planner.firebaseapp.com' },
  { id: 'p4', label: 'Ученик 4', avatar: '⭐', email: 'lifebalance-4@apprentice-planner.firebaseapp.com' },
  { id: 'p5', label: 'RS', avatar: '⭐', email: 'lifebalance-5@apprentice-planner.firebaseapp.com' },
];
// Добавление профиля: новая строка с уникальными id/email и новый пользователь
// Firebase Authentication. Пароль в Firebase = LB-PIN- + четыре цифры.
