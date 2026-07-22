import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

/**
 * Upload a quiz image to Supabase Storage.
 * @param {File} file - The image file to upload.
 * @returns {Promise<string>} The public URL of the uploaded image.
 */
export async function uploadQuizImage(file) {
  const ext = file.name.split(".").pop();
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const filePath = `quiz-images/${fileName}`;

  const { error } = await supabase.storage
    .from("quiz-images")
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false,
    });

  if (error) {
    throw new Error(`Upload failed: ${error.message}`);
  }

  const { data } = supabase.storage
    .from("quiz-images")
    .getPublicUrl(filePath);

  return data.publicUrl;
}

/**
 * Delete a quiz image from Supabase Storage.
 * @param {string} publicUrl - The public URL of the image to delete.
 */
export async function deleteQuizImage(publicUrl) {
  // Extract the path from the public URL
  // URL format: https://<project>.supabase.co/storage/v1/object/public/quiz-images/quiz-images/<filename>
  const match = publicUrl.match(/\/quiz-images\/(.+)$/);
  if (!match) return;

  const filePath = `quiz-images/${match[1]}`;
  await supabase.storage.from("quiz-images").remove([filePath]);
}
