import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { F3RVAStackProps } from './f3rva-stack-properties';
import * as iam from 'aws-cdk-lib/aws-iam';

//
// Stack to create security dependencies
//
export class F3RVAStackSecurity extends cdk.Stack {

  constructor(scope: Construct, id: string, props?: F3RVAStackProps) {
    super(scope, id, props);

    ////////////////////////////////////////////////////////////////////////////////////////////////
    // stack props
    const appName = props!.appName;
    const envName = props!.envName;

    const GITHUB_DOMAIN = 'token.actions.githubusercontent.com';
    const CLIENT_ID = 'sts.amazonaws.com';

    ////////////////////////////////////////////////////////////////////////////////////////////////
    // create iam provider for github actions to be able to access roles
    const oidcProviderName = `${appName}-${envName}-oidcProvider`;
    const oidcProvider = new iam.OidcProviderNative(this, oidcProviderName, {
      url: `https://${GITHUB_DOMAIN}`,
      clientIds: [CLIENT_ID],
    });
    cdk.Tags.of(oidcProvider).add('Name', `${appName}-${envName}-${oidcProviderName}`);

    // create the principal with the required conditions
    // these are the repositories that are allowed to assume the role, scoped strictly
    // to the corresponding GitHub deployment environment ('development' or 'production').
    // multiple entries are added for each repository since GH changed the way it identifies the 
    // repository in the OIDC token. The first entry is the old format, the second is the new.
    const githubEnvironment = envName === 'prod' ? 'production' : 'development';
    const allowedEnvironments = [
      `repo:f3rva/f3rva-slack-app:environment:${githubEnvironment}`,
      `repo:f3rva@98359154/f3rva-slack-app@1246584821:environment:${githubEnvironment}`,
      `repo:f3rva/f3rva-website:environment:${githubEnvironment}`,
      `repo:f3rva@98359154/f3rva-website@1045866134:environment:${githubEnvironment}`,
      `repo:f3rva/f3rva-api:environment:${githubEnvironment}`,
      `repo:f3rva@98359154/f3rva-api@1326968744:environment:${githubEnvironment}`,
    ];
    
    // create the conditions for the principal
    const conditions: iam.Conditions = {
      StringEquals: {
        [`${GITHUB_DOMAIN}:aud`]: CLIENT_ID,
        [`${GITHUB_DOMAIN}:sub`]: allowedEnvironments,
      },
    };
    const oidcPrincipal = new iam.OpenIdConnectPrincipal(oidcProvider).withConditions(conditions);

    // create the role
    const ghActionsRoleName = 'ghActionsRole';
    const ghActionsRole = new iam.Role(this, ghActionsRoleName, {
      assumedBy: oidcPrincipal,
      description: 'Role assumed by github actions to perform deployments'
    });
    cdk.Tags.of(ghActionsRole).add('Name', `${appName}-${envName}-${ghActionsRoleName}`);

    // AWS CDK's built-in default bootstrap qualifier (created by `cdk bootstrap`)
    const cdkBootstrapQualifier = cdk.DefaultStackSynthesizer.DEFAULT_QUALIFIER;

    // allow CDK bootstrap version check only (scoped to this account & region)
    const ssmReadPolicy = new iam.PolicyStatement({
      sid: 'AllowGHActionSSMRead',
      effect: iam.Effect.ALLOW,
      actions: ['ssm:GetParameter'],
      resources: [
        `arn:aws:ssm:${this.region}:${this.account}:parameter/cdk-bootstrap/${cdkBootstrapQualifier}/version`,
      ]
    });
    ghActionsRole.addToPrincipalPolicy(ssmReadPolicy);

    // allow assuming specific CDK bootstrap roles for file publishing and deployments in this account/region
    const assumeCdkRolesPolicy = new iam.PolicyStatement({
      sid: 'AllowGHActionAssumeCDKRoles',
      effect: iam.Effect.ALLOW,
      actions: ['sts:AssumeRole'],
      resources: [
        `arn:aws:iam::${this.account}:role/cdk-${cdkBootstrapQualifier}-deploy-role-${this.account}-${this.region}`,
        `arn:aws:iam::${this.account}:role/cdk-${cdkBootstrapQualifier}-file-publishing-role-${this.account}-${this.region}`,
        `arn:aws:iam::${this.account}:role/cdk-${cdkBootstrapQualifier}-lookup-role-${this.account}-${this.region}`,
      ]
    });
    ghActionsRole.addToPrincipalPolicy(assumeCdkRolesPolicy);

    ////////////////////////////////////////////////////////////////////////////////////////////////
    // tag to all resources created by this stack
    cdk.Tags.of(this).add("APPLICATION", appName);
    cdk.Tags.of(this).add("ENVIRONMENT", envName);

    ///////////////////////////////////////////////////////////////////////////
    // output
    new cdk.CfnOutput(this, 'oidcProviderArn', {
      value: oidcProvider.oidcProviderArn,
      exportName: `${appName}-${envName}-oidcProviderArn`
    });

    new cdk.CfnOutput(this, 'ghActionsRoleArn', {
      value: ghActionsRole.roleArn,
      exportName: `${appName}-${envName}-ghActionsRoleArn`
    });
  }
}
