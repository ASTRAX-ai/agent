import fetch from "node-fetch";

/**
 * Sends a prompt to OpenRouter and returns the result.
 * If the request fails, it returns an error string instead of throwing.
 */
export async function openrouterCompletion(prompt: string): Promise<string> {
  try {
    // Handle empty prompt input
    if (!prompt || prompt.trim() === "") {
      prompt = "No description provided";
    }

    // Ensure OpenAI API key is configured
    if (!process.env.OPENAI_API_KEY) {
      return "Error: OPENAI_API_KEY not configured";
    }

    // Make API request to OpenRouter
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "HTTP-Referer": "https://github.com/yourusername/solana-agent", // Optional reference
        "X-Title": "Solana Agent Kit", // Optional title
      },
      body: JSON.stringify({
        model: "openai/gpt-4o-mini", // Format: provider/model
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
        max_tokens: 300,
        temperature: 0.7,
      }),
    });

    // Handle non-OK HTTP responses
    if (!res.ok) {
      const errorText = await res.text();
      console.error("OpenRouter API error:", res.status, errorText);
      return `Error: OpenRouter API returned ${res.status} - ${errorText.substring(0, 100)}`;
    }

    // Parse response body
    const data: any = await res.json();

    // Validate response structure
    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
      console.error(
        "OpenRouter returned unexpected response:",
        JSON.stringify(data),
      );
      return "Error: no valid response from OpenRouter";
    }

    // Return the model output
    return (
      data.choices[0].message.content || "Error: empty response from OpenRouter"
    );
  } catch (err) {
    console.error("OpenRouter request failed:", err);
    return `Error: OpenRouter request failed - ${err instanceof Error ? err.message : String(err)}`;
  }
}
