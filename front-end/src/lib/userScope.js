function hashString(value) {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash) ^ value.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

export function getUserScope(userData) {
  if (!userData || !userData.token) {
    return null;
  }

  const userId = userData.user?.id ?? userData.id;
  if (userId !== undefined && userId !== null && userId !== '') {
    return `user:${String(userId)}`;
  }

  const email = userData.user?.email || userData.email;
  if (typeof email === 'string' && email.trim()) {
    return `email:${email.trim().toLowerCase()}`;
  }

  return `session:${hashString(String(userData.token))}`;
}
