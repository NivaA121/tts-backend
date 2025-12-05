// server/index.js

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { createClient } = require("@supabase/supabase-js");

const app = express();
app.use(cors({
  origin: "*",   // During development
}));
app.use(express.json());

const port = process.env.PORT || 3001;

// Supabase initialization
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

// ElevenLabs API
const ELEVEN_API_KEY = process.env.ELEVEN_API_KEY;
const ELEVEN_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"; // Default free voice "Rachel"

app.get("/", (req, res) => {
  res.send("ElevenLabs TTS Backend is running!");
});

app.post("/api/convert", async (req, res) => {
  const text = req.body.text;
  const userId = req.body.user_id; // ✅ NEW (user id from frontend)

  // Validate text
  if (!text) {
    return res.status(400).json({ error: "Text input is required." });
  }

  // Validate user_id
  if (!userId) {
    return res.status(400).json({ error: "user_id is required." });
  }

  try {
    // 1. Call ElevenLabs TTS
    const ttsResponse = await axios.post(
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE_ID}`,
      {
        text: text,
        model_id: "eleven_multilingual_v2",
      },
      {
        headers: {
          "xi-api-key": ELEVEN_API_KEY,
          "Content-Type": "application/json",
        },
        responseType: "arraybuffer",
      }
    );

    const audioBuffer = Buffer.from(ttsResponse.data);

    // 2. Upload MP3 to Supabase Storage
    const fileName = `${Date.now()}-tts.mp3`;
    const filePath = `tts_audio/${fileName}`;

    const { error: uploadError } = await supabase.storage
      .from("tts-bucket")
      .upload(filePath, audioBuffer, {
        contentType: "audio/mpeg",
      });

    if (uploadError) {
      console.log(uploadError);
      return res.status(500).json({
        error: "Failed to upload audio to Supabase.",
      });
    }

    // 3. Get Public URL
    const { data: { publicUrl } } = supabase.storage
      .from("tts-bucket")
      .getPublicUrl(filePath);

    // 4. Save History WITH user_id (IMPORTANT)
    const { error: dbError } = await supabase.from("tts_conversions").insert([
      {
        input_text: text,
        audio_url: publicUrl,
        user_id: userId, // ✅ Save user id in DB
      },
    ]);

    if (dbError) {
      console.log(dbError);
      return res.status(500).json({
        error: "Failed to save history to database.",
      });
    }

    res.json({
      message: "Audio generated successfully!",
      audioUrl: publicUrl,
    });

  } catch (error) {
    console.error(error.response?.data || error);
    res.status(500).json({
      error: `TTS Error: ${error.message}`,
    });
  }
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
