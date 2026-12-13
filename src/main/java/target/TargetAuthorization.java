package target;

import configuration.Config;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;

final class TargetAuthorization {

    private TargetAuthorization() {}

    static String bearer(URI uri) throws IOException {
        var tokenFile = Config.TARGET_BEARER_TOKEN_FILE;
        if (tokenFile == null) {
            return null;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            throw new IOException("Target bearer authentication requires HTTPS");
        }

        final String token;
        try {
            token = Files.readString(Path.of(tokenFile)).strip();
        } catch (IOException | IllegalArgumentException error) {
            throw new IOException("Target bearer token file could not be read", error);
        }
        if (token.isEmpty() || token.chars().anyMatch(c -> c <= 32 || c >= 127)) {
            throw new IOException("Target bearer token file does not contain a valid token");
        }
        return "Bearer " + token;
    }
}
