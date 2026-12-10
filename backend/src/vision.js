// Image understanding hook. The demo trusts a client-side dominant colour.
// Production: send the photo to a vision model and return structured attributes:
//   { category, colors[], brand, distinguishingMarks[], embedding[] }
async function analyzeImage(/* base64, mimeType */) {
  return null; // not configured
}
module.exports = { analyzeImage };
