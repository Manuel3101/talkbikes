export function minutesInMs(seconds: number) {
  return seconds * 60 * 1000;
}
export function hoursInMs(hours: number) {
  return hours * minutesInMs(60);
}
export function daysInMs(days: number) {
  return days * hoursInMs(24);
}
