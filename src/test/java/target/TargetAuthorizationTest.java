package target;

import configuration.Config;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.util.Objects;

public class TargetAuthorizationTest {

    public static void main(String[] args) throws IOException {
        var httpsTarget = URI.create("https://gateway.example/healthcheck");
        var httpTarget = URI.create("http://gateway.example/healthcheck");
        var tokenFile = Files.createTempFile("target-bearer-token", ".txt");
        try {
            assertEquals(null, TargetAuthorization.bearer(httpTarget));
            Config.TARGET_BEARER_TOKEN_FILE = tokenFile.toString();

            Files.writeString(tokenFile, "first-token\n");
            assertEquals("Bearer first-token", TargetAuthorization.bearer(httpsTarget));
            assertRejected(httpTarget, "requires HTTPS");

            Files.writeString(tokenFile, "rotated-token\n");
            assertEquals("Bearer rotated-token", TargetAuthorization.bearer(httpsTarget));

            Files.writeString(tokenFile, " \n");
            assertRejected(httpsTarget, "does not contain a valid token");
            Files.writeString(tokenFile, "token\nwith-another-line");
            assertRejected(httpsTarget, "does not contain a valid token");

            Files.delete(tokenFile);
            assertRejected(httpsTarget, "could not be read");
        } finally {
            Config.TARGET_BEARER_TOKEN_FILE = null;
            Files.deleteIfExists(tokenFile);
        }
    }

    private static void assertEquals(String expected, String actual) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("Unexpected target Authorization header");
        }
    }

    private static void assertRejected(URI uri, String expected) throws IOException {
        try {
            TargetAuthorization.bearer(uri);
        } catch (IOException error) {
            if (error.getMessage().contains(expected)) {
                return;
            }
            throw error;
        }
        throw new AssertionError("Target bearer unexpectedly accepted the request");
    }
}
