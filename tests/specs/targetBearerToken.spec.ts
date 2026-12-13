import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {HttpMethod} from '@osskit/wiremock-client';
import {Network} from 'testcontainers';
import {dafkaConsumer} from '../testcontainers/dafkaConsumer.js';
import {kafka} from '../testcontainers/kafka.js';
import {wiremock} from '../testcontainers/wiremock.js';

const generateStores = (directory: string) => {
    const keyStore = join(directory, 'target.p12');
    const certificate = join(directory, 'target.crt');
    const trustStore = join(directory, 'trust.p12');
    const password = ['-storepass', 'changeit'];
    execFileSync('keytool', [
        '-genkeypair',
        '-alias',
        'target',
        '-keyalg',
        'RSA',
        '-dname',
        'CN=mocks',
        '-ext',
        'SAN=dns:mocks',
        '-validity',
        '1',
        '-storetype',
        'PKCS12',
        '-keystore',
        keyStore,
        ...password,
    ]);
    execFileSync('keytool', [
        '-exportcert',
        '-alias',
        'target',
        '-keystore',
        keyStore,
        '-file',
        certificate,
        ...password,
    ]);
    execFileSync('keytool', [
        '-importcert',
        '-noprompt',
        '-alias',
        'target',
        '-file',
        certificate,
        '-storetype',
        'PKCS12',
        '-keystore',
        trustStore,
        ...password,
    ]);
    return {keyStore, trustStore};
};

describe('projected bearer authentication', () => {
    it(
        'authenticates HTTPS health and callback requests, ignoring the bearer from Kafka',
        async () => {
            const directory = mkdtempSync(join(tmpdir(), 'dafka-target-auth-'));
            const cleanups: (() => Promise<unknown>)[] = [];
            try {
                const {keyStore, trustStore} = generateStores(directory);
                const tokenFile = join(directory, 'token');
                writeFileSync(tokenFile, 'projected-test-token\n');
                const network = await new Network().start();
                cleanups.push(() => network.stop());
                const broker = await kafka(network, ['events']);
                cleanups.push(broker.stop);
                const mock = await wiremock(network, keyStore);
                cleanups.push(mock.stop);
                const headers = {Authorization: {equalTo: 'Bearer projected-test-token'}};
                const health = await mock.client.createMapping({
                    request: {method: HttpMethod.Get, url: '/health', headers},
                    response: {status: 200},
                });
                const callback = await mock.client.createMapping({
                    request: {method: HttpMethod.Post, url: '/callback', headers},
                    response: {status: 200},
                });
                const consumer = await dafkaConsumer(
                    network,
                    {
                        KAFKA_BROKER: 'kafka:9092',
                        GROUP_ID: 'projected-bearer-test',
                        TARGET_BASE_URL: 'https://mocks:8443',
                        TARGET_HEALTHCHECK: '/health',
                        TARGET_BEARER_TOKEN_FILE: '/tmp/dafka-target-token',
                        TOPICS_ROUTES: 'events:/callback',
                        JAVA_TOOL_OPTIONS:
                            '-Djavax.net.ssl.trustStore=/tmp/dafka-target-trust.p12 -Djavax.net.ssl.trustStorePassword=changeit',
                    },
                    true,
                    [
                        {source: tokenFile, target: '/tmp/dafka-target-token'},
                        {source: trustStore, target: '/tmp/dafka-target-trust.p12'},
                    ]
                );
                cleanups.push(consumer.stop);

                const producer = broker.client.producer();
                await producer.connect();
                cleanups.push(() => producer.disconnect());
                const payload = {data: 'projection'};
                await producer.send({
                    topic: 'events',
                    messages: [{value: JSON.stringify(payload), headers: {authorization: 'Bearer from-kafka'}}],
                });

                await expect(mock.client.waitForCalls(health)).resolves.not.toHaveLength(0);
                const calls = await mock.client.waitForCalls(callback);
                expect(calls.map(({body}) => body)).toContainEqual(payload);
            } finally {
                try {
                    for (const cleanup of cleanups.reverse()) {
                        await cleanup();
                    }
                } finally {
                    rmSync(directory, {recursive: true, force: true});
                }
            }
        },
        5 * 60 * 1000
    );
});
