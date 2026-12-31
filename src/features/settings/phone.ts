import { phoneSupport } from '../../../modules/camera-looks/index';
import { FULL_PHONE, type Phone, readPhone } from './phoneFit';

let known: Phone | null = null;

/** What this phone can do. It never changes, so it is asked for once. */
export function phone(): Phone {
  try {
    return (known ??= readPhone(phoneSupport()));
  } catch {
    return FULL_PHONE; // an app built before this existed
  }
}
