import type {StartedNetwork} from 'testcontainers';
import {GenericContainer} from 'testcontainers';
import {WireMockClient} from '@osskit/wiremock-client';

export const wiremock = async (network: StartedNetwork, keyStore?: string) => {
    let container = new GenericContainer('wiremock/wiremock')
        .withExposedPorts(8080)
        .withNetwork(network)
        .withNetworkAliases('mocks')
        .withCommand(['--verbose']);

    if (keyStore) {
        container = container
            .withCopyFilesToContainer([{source: keyStore, target: '/tmp/target.p12'}])
            .withCommand([
                '--https-port',
                '8443',
                '--https-keystore',
                '/tmp/target.p12',
                '--keystore-type',
                'PKCS12',
                '--keystore-password',
                'changeit',
                '--key-manager-password',
                'changeit',
            ]);
    }

    let startedContainer = await container.start();
    let client = new WireMockClient(`http://localhost:${startedContainer.getMappedPort(8080)}`);

    return {
        client,
        stop: () => startedContainer.stop(),
    };
};
