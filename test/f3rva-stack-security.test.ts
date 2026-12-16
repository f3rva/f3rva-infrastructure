import { describe, it, expect } from '@jest/globals';
import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { F3RVAStackSecurity } from '../lib/f3rva-stack-security';
import { F3RVAStackProps, F3RVAStackDNSProps } from '../lib/f3rva-stack-properties';

describe('F3RVAStackSecurity', () => {
  const buildStackProps = (envName: 'dev' | 'prod', account: string): F3RVAStackProps => {
    const env = { account, region: 'us-east-1' };
    const dns: F3RVAStackDNSProps = {
      env,
      appName: 'f3rva',
      envName,
      hostedZones: [envName === 'prod' ? 'f3rva.org' : 'dev.f3rva.org'],
      inboundSMTP: 'inbound-smtp.us-east-1.amazonaws.com',
    };

    return {
      env,
      dns,
      appName: 'f3rva',
      envName,
      databaseInstanceName: `f3rva_${envName}`,
      databaseInstanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MICRO),
      bdDatabaseName: 'f3rva_bd',
      webDatabaseName: 'f3rva_web',
      webInstanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MICRO),
      amiId: 'ami-05a3e0187917e3e24',
      keyPairName: 'keypair',
      adminEmailSource: `admin@${envName === 'prod' ? 'f3rva.org' : 'dev.f3rva.org'}`,
      adminEmailDestination: `admin@f3rva.org`,
      baseDomain: envName === 'prod' ? 'f3rva.org' : 'dev.f3rva.org',
      bdDomainName: `bigdata.${envName === 'prod' ? 'f3rva.org' : 'dev.f3rva.org'}`,
      webDomainName: `www.${envName === 'prod' ? 'f3rva.org' : 'dev.f3rva.org'}`,
      apiDomainName: `api.${envName === 'prod' ? 'f3rva.org' : 'dev.f3rva.org'}`,
      f3rvaRegionId: '25240',
    };
  };

  it('scopes dev OIDC trust policy strictly to environment:development with StringEquals and no wildcards', () => {
    const app = new cdk.App();
    const stack = new F3RVAStackSecurity(app, 'TestSecurityDev', buildStackProps('dev', '123456789012'));
    const template = Template.fromStack(stack);

    const expectedSubs = [
      'repo:f3rva/f3rva-slack-app:environment:development',
      'repo:f3rva@98359154/f3rva-slack-app@1246584821:environment:development',
      'repo:f3rva/f3rva-website:environment:development',
      'repo:f3rva@98359154/f3rva-website@1045866134:environment:development',
      'repo:f3rva/f3rva-api:environment:development',
      'repo:f3rva@98359154/f3rva-api@1326968744:environment:development',
    ];

    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Effect: 'Allow',
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': expectedSubs,
              },
            },
          }),
        ],
      },
    });

    const roles = template.findResources('AWS::IAM::Role');
    const serialized = JSON.stringify(roles);
    expect(serialized).not.toContain('StringLike');
    expect(serialized).not.toContain(':*');
  });

  it('scopes prod OIDC trust policy strictly to environment:production with StringEquals', () => {
    const app = new cdk.App();
    const stack = new F3RVAStackSecurity(app, 'TestSecurityProd', buildStackProps('prod', '999999999999'));
    const template = Template.fromStack(stack);

    const expectedSubs = [
      'repo:f3rva/f3rva-slack-app:environment:production',
      'repo:f3rva@98359154/f3rva-slack-app@1246584821:environment:production',
      'repo:f3rva/f3rva-website:environment:production',
      'repo:f3rva@98359154/f3rva-website@1045866134:environment:production',
      'repo:f3rva/f3rva-api:environment:production',
      'repo:f3rva@98359154/f3rva-api@1326968744:environment:production',
    ];

    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Effect: 'Allow',
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': expectedSubs,
              },
            },
          }),
        ],
      },
    });
  });

  it('restricts SSM reads to CDK bootstrap version and CDK role assumptions to the current account and region', () => {
    const app = new cdk.App();
    const stack = new F3RVAStackSecurity(app, 'TestSecurityPolicies', buildStackProps('dev', '123456789012'));
    const template = Template.fromStack(stack);

    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Sid: 'AllowGHActionSSMRead',
            Effect: 'Allow',
            Action: 'ssm:GetParameter',
            Resource: 'arn:aws:ssm:us-east-1:123456789012:parameter/cdk-bootstrap/hnb659fds/version',
          },
          {
            Sid: 'AllowGHActionAssumeCDKRoles',
            Effect: 'Allow',
            Action: 'sts:AssumeRole',
            Resource: [
              'arn:aws:iam::123456789012:role/cdk-hnb659fds-deploy-role-123456789012-us-east-1',
              'arn:aws:iam::123456789012:role/cdk-hnb659fds-file-publishing-role-123456789012-us-east-1',
              'arn:aws:iam::123456789012:role/cdk-hnb659fds-lookup-role-123456789012-us-east-1',
            ],
          },
        ],
      },
    });

    const policies = template.findResources('AWS::IAM::Policy');
    const serialized = JSON.stringify(policies);
    expect(serialized).not.toContain('parameter/f3rva/');
    expect(serialized).not.toContain('arn:aws:iam::*:role/cdk-hnb659fds-*');
  });
});
