const NOISE_SECONDS = 2;
const LISTEN_SECONDS = 4.3;
const NOISE_VOLUME = 0.4; // 0 to 1
const PLAYBACK_PEAK = 0.8; // recordings are boosted until their loudest point is here
const MAX_BOOST = 100; // limit on that boost, so near-silence stays quiet

let audioCtx = null; // one shared AudioContext, created on the first click

//response text

const lrussolo = `Noise triumphs and reigns supreme over the sensibility of men. (Luigi Russolo 1913)
 Identify a family of noise. Master its mechanical / technical principles and build a machine.
 Abandon Rhythm. Identify new noises. <a href="https://monoskop.org/File:Russolo_Luigi_The_Art_of_Noises.jpg">Art of Noises</a>`;

async function sonic() {
  const model = document.getElementById("model").value;
  const button = document.getElementById("subbutton");

  button.disabled = true; // no overlapping sounds
  try {
    // Browsers only allow sound after a user action, so set this up on the click.
    if (!audioCtx) audioCtx = new AudioContext();
    await audioCtx.resume();

    if (model === "johncage") {
      const recording = await listen();
      const playback = playRecording(recording);
      respond("listening is other people"); // appears as the playback starts
      if (peakOf(recording) < 0.00001) { // compressed silence is rarely exactly 0
        setStatus("The microphone recorded only silence. Is the right one selected, and unmuted?");
      }
      await playback;
    } else if (model === "russolo") {
      //await noise();
      respond(lrussolo);
    }/*else if (model === "noise") {
      await noise();
      respond("noise is the refusal of sound");
    }*/
  } catch (err) {
    console.error(err);
    setStatus("Something went wrong: " + err.message);
  } finally {
    button.disabled = false;
  }
}

// ---------- Sonnet.Noise ----------

// Pink noise: white noise filtered so each octave carries equal energy, which
// sounds deeper and softer. The filter is Paul Kellet's well-known approximation.
function createPinkNoiseBufferNode(ctx) {
  const bufferSize = NOISE_SECONDS * ctx.sampleRate;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let peak = 0;

  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1; // random number between -1 and 1
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    peak = Math.max(peak, Math.abs(data[i]));
  }

  // Scale so the loudest point is exactly 1; NOISE_VOLUME sets the level.
  for (let i = 0; i < bufferSize; i++) data[i] /= peak;

  const pinkNoise = ctx.createBufferSource();
  pinkNoise.buffer = buffer;
  return pinkNoise;
}

function noise() {
  const node = createPinkNoiseBufferNode(audioCtx);
  const volume = audioCtx.createGain();
  volume.gain.value = NOISE_VOLUME;
  node.connect(volume);
  return play(node, volume);
}

// ---------- Sonnet.JohnCage ----------

// Records from the microphone and returns the sound as an AudioBuffer.
async function listen() {
  // Ask for the microphone. The processing is off because it is designed to
  // remove room sound, which is what we want to hear.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  let blob;
  try {
    setStatus("Listening…");
    blob = await record(stream, LISTEN_SECONDS);
  } finally {
    setStatus("");
    stream.getTracks().forEach((track) => track.stop()); // turn the mic off
  }

  await audioCtx.resume(); // the permission prompt or mic can pause audio output
  return audioCtx.decodeAudioData(await blob.arrayBuffer());
}

// Plays a recording, boosted because raw room sound is very quiet.
function playRecording(recording) {
  const node = audioCtx.createBufferSource();
  node.buffer = recording;
  const volume = audioCtx.createGain();
  const peak = peakOf(recording);
  volume.gain.value = peak > 0 ? Math.min(PLAYBACK_PEAK / peak, MAX_BOOST) : 1;
  node.connect(volume);
  return play(node, volume);
}

// The loudest point in a recording, from 0 (silence) to about 1.
function peakOf(recording) {
  let peak = 0;
  for (let c = 0; c < recording.numberOfChannels; c++) {
    for (const v of recording.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  }
  return peak;
}

// Records for the given time and resolves with the audio as a Blob.
function record(stream, seconds) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => chunks.push(e.data);
    mediaRecorder.onstop = () =>
      resolve(new Blob(chunks, { type: mediaRecorder.mimeType }));
    mediaRecorder.onerror = (e) => reject(e.error || new Error("Recording failed"));
    mediaRecorder.onstart = () =>
      setTimeout(() => mediaRecorder.stop(), seconds * 1000);
    mediaRecorder.start();
  });
}

// ---------- shared ----------

// Sends `output` to the speakers, starts `source`, and resolves when it ends.
function play(source, output) {
  return new Promise((resolve) => {
    output.connect(audioCtx.destination);
    source.onended = resolve;
    source.start();
  });
}

function setStatus(text) {
  document.getElementById("status").textContent = text;
}

// Prints the response under the current prompt, then adds a new empty prompt.
function respond(text) {
  setStatus("");
  const conversation = document.getElementById("conversation");
  const oldPrompt = conversation.querySelector(".subtext:not(.past)");
  const newPrompt = oldPrompt.cloneNode(false); // same tag and attributes, no text
  oldPrompt.classList.add("past");
  oldPrompt.removeAttribute("contenteditable"); // only matters if you add it in the HTML

  const response = document.createElement("p");
  response.className = "response";
  response.innerHTML = text;

  conversation.append(response, newPrompt);
}