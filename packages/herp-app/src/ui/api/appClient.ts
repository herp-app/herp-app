/**
 * The app API client lives in `herp-widget/runtime` so that a widget rendered by the host and a
 * page embedded in an iframe use the very same implementation.
 */
export { createAppApi } from "herp-widget/runtime";
