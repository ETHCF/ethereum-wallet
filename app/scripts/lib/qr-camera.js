import jsQR from 'jsqr';

const SCAN_INTERVAL_MS = 50;

function cameraError(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return new Error(
        'Camera access is blocked. Allow the camera for this page in your browser, then try again.',
      );
    case 'NotFoundError':
      return new Error('No camera was found.');
    case 'NotReadableError':
      return new Error('The camera is being used by another application.');
    default:
      return error;
  }
}

/**
 * Reads QR codes from the camera until aborted. Frames are decoded here and
 * never stored or sent anywhere.
 *
 * @param {object} options - Options.
 * @param {HTMLVideoElement} options.video - Shows what the camera sees.
 * @param {Function} options.onText - Called with the text of each code read.
 * @param {AbortSignal} options.signal - Stops scanning and frees the camera.
 */
export async function scanQrCodes({ video, onText, signal }) {
  let stream;
  try {
    stream = await window.navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (error) {
    throw cameraError(error);
  }
  let timer;
  const stop = () => {
    clearTimeout(timer);
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  if (signal.aborted) {
    stop();
    return;
  }
  signal.addEventListener('abort', stop, { once: true });
  video.srcObject = stream;
  await video.play();

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const scan = () => {
    if (signal.aborted) {
      return;
    }
    // The square in the middle, which is the part the page shows.
    const size = Math.min(video.videoWidth, video.videoHeight);
    if (size) {
      canvas.width = size;
      canvas.height = size;
      context.drawImage(
        video,
        (video.videoWidth - size) / 2,
        (video.videoHeight - size) / 2,
        size,
        size,
        0,
        0,
        size,
        size,
      );
      const code = jsQR(
        context.getImageData(0, 0, size, size).data,
        size,
        size,
        { inversionAttempts: 'dontInvert' },
      );
      if (code?.data) {
        onText(code.data);
      }
    }
    if (!signal.aborted) {
      timer = setTimeout(scan, SCAN_INTERVAL_MS);
    }
  };
  scan();
}
