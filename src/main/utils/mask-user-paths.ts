const USER_FOLDER = /([\\/]+(?:Users|home)[\\/]+)[^\\/"]+/gi;

export function maskUserPaths<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value).replace(USER_FOLDER, '$1***'));
}
