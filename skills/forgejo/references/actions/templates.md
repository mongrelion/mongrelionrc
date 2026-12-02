# Copy-paste workflow templates

## Minimal CI

```yaml
on: [push]
jobs:
  ci:
    runs-on: docker
    steps:
      - uses: actions/checkout@v6
      - run: echo "Running CI"
```

## Multi-job pipeline

```yaml
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  lint:
    runs-on: docker
    steps:
      - uses: actions/checkout@v6
      - run: echo "Linting..."

  test:
    needs: [lint]
    runs-on: docker
    strategy:
      matrix:
        version: ['18', '20', '22']
    steps:
      - uses: actions/checkout@v6
      - run: echo "Testing on Node ${{ matrix.version }}..."

  deploy:
    needs: [test]
    if: forgejo.ref == 'refs/heads/main'
    runs-on: docker
    steps:
      - run: echo "Deploying..."
```

## Reusable workflow

```yaml
# .forgejo/workflows/reusable.yml
on:
  workflow_call:
    inputs:
      environment:
        required: true
        type: string
    secrets:
      deploy_key:
        required: true

jobs:
  deploy:
    runs-on: docker
    steps:
      - uses: actions/checkout@v6
      - run: echo "Deploying to ${{ inputs.environment }}"
      - run: echo "Using key ${{ secrets.deploy_key }}"
```

```yaml
# .forgejo/workflows/deploy.yml
on: [push]
jobs:
  deploy-staging:
    uses: ./.forgejo/workflows/reusable.yml
    with:
      environment: staging
    secrets:
      deploy_key: ${{ secrets.STAGING_KEY }}
```

## Services and integration test

```yaml
on: [push]
jobs:
  integration:
    runs-on: docker
    services:
      pgsql:
        image: postgres:16
        env:
          POSTGRES_DB: myapp_test
          POSTGRES_USER: myapp
          POSTGRES_PASSWORD: secret
      redis:
        image: redis:7-alpine
        options: --health-cmd "redis-cli ping" --health-interval 5s
    steps:
      - uses: actions/checkout@v6
      - run: |
          PGPASSWORD=secret psql -h pgsql -U myapp -d myapp_test -c 'SELECT 1'
          redis-cli -h redis ping
```

## OIDC with AWS

```yaml
name: Deploy to AWS
on: [push]
enable-openid-connect: true
jobs:
  deploy:
    runs-on: docker
    steps:
      - uses: actions/checkout@v6
      - name: Configure AWS credentials
        uses: https://code.forgejo.org/aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::123456789:role/MyDeployRole
          aws-region: us-east-1
      - run: aws s3 sync ./dist s3://my-bucket
```

## Where to adapt

- Triggers and defaults: [`workflows.md`](workflows.md)
- Jobs, matrix, outputs: [`jobs.md`](jobs.md)
- Containers/services: [`containers-and-services.md`](containers-and-services.md)
- Secrets/OIDC: [`security.md`](security.md)
